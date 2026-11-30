const pool = require('../config/db');

const WORKING_STATUSES = ['Good', 'Bad', 'Unknown'];
const WORKING_STATUS_ERROR = 'working_status must be Good, Bad, or Unknown';

// Fields that CSV/ingestion imports (csvController.js, data-ingestion/ingest.py)
// also write. Once a POC/ADMIN manually changes one of these via the portal,
// it is added to devices.locked_fields so later CSV re-imports leave it alone
// until someone edits it again.
const LOCKABLE_FIELDS = ['current_user', 'location_site', 'placement_type', 'usage_purpose', 'device_repurpose'];

// Helper: compare submitted field values against the current record, returning
// only the ones that actually changed as { field: { oldStr, newStr } }.
const getChangedFields = (oldRecord, newFields) => {
  const changed = {};
  for (const [field, newValue] of Object.entries(newFields)) {
    const oldValue = oldRecord[field];
    const oldStr = oldValue == null ? '' : String(oldValue);
    const newStr = newValue == null ? '' : String(newValue);
    if (oldStr !== newStr) {
      changed[field] = { oldStr, newStr };
    }
  }
  return changed;
};

// Helper: log field-level changes to audit table
const logAuditChanges = async (macAddress, changedFields, updatedBy) => {
  const entries = Object.entries(changedFields).map(([field, { oldStr, newStr }]) => (
    [macAddress, field, oldStr || null, newStr || null, updatedBy]
  ));
  if (entries.length > 0) {
    const values = entries.map((_, i) => {
      const base = i * 5;
      return `($${base+1}, $${base+2}, $${base+3}, $${base+4}, $${base+5})`;
    }).join(', ');
    const params = entries.flat();
    await pool.query(
      `INSERT INTO device_audit_log (mac_address, field_name, old_value, new_value, updated_by) VALUES ${values}`,
      params
    );
  }
};

// Helper: append any newly-changed lockable fields to the updates/values arrays
// so they get merged into devices.locked_fields in the same UPDATE statement.
const applyFieldLocking = (changedFields, updates, values, paramCount) => {
  const lockableChanged = Object.keys(changedFields).filter(f => LOCKABLE_FIELDS.includes(f));
  if (lockableChanged.length > 0) {
    updates.push(`locked_fields = ARRAY(SELECT DISTINCT unnest(locked_fields || $${paramCount}::text[]))`);
    values.push(lockableChanged);
    paramCount++;
  }
  return paramCount;
};

const getDevices = async (req, res) => {
  try {
    const {
      search = '',
      deviceType = '',
      status = '',
      vendor = '',
      team = '',
      modelType = '',
      workingStatus = '',
      sortBy = 'mac_address',
      sortOrder = 'asc',
      page = 1,
      limit = 15
    } = req.query;

    if (workingStatus && !WORKING_STATUSES.includes(workingStatus)) {
      return res.status(400).json({ error: WORKING_STATUS_ERROR });
    }

    let query = 'SELECT * FROM devices WHERE 1=1';
    const params = [];
    let paramCount = 1;

    if (search) {
      params.push(`%${search}%`);
      query += ` AND (mac_address ILIKE $${paramCount} OR model_name ILIKE $${paramCount} OR model_alias ILIKE $${paramCount} OR model_type ILIKE $${paramCount} OR vendor ILIKE $${paramCount} OR team_name ILIKE $${paramCount} OR current_team ILIKE $${paramCount})`;
      paramCount++;
    }

    if (deviceType) {
      params.push(deviceType);
      query += ` AND device_type = $${paramCount}`;
      paramCount++;
    }

    if (vendor) {
      params.push(vendor);
      query += ` AND vendor = $${paramCount}`;
      paramCount++;
    }

    if (team) {
      params.push(team);
      query += ` AND team_name = $${paramCount}`;
      paramCount++;
    }

    if (modelType) {
      params.push(modelType);
      query += ` AND model_type = $${paramCount}`;
      paramCount++;
    }

    if (workingStatus) {
      params.push(workingStatus);
      query += ` AND working_status = $${paramCount}`;
      paramCount++;
    }

    const countQuery = query.replace('SELECT *', 'SELECT COUNT(*)');
    const countResult = await pool.query(countQuery, params);
    const totalRecords = parseInt(countResult.rows[0].count);

    const validSortColumns = ['mac_address', 'model_name', 'device_type', 'vendor', 'team_name', 'location_site', 'working_status'];
    const sortColumn = validSortColumns.includes(sortBy) ? sortBy : 'mac_address';
    const sortDirection = sortOrder.toLowerCase() === 'desc' ? 'DESC' : 'ASC';

    query += ` ORDER BY ${sortColumn} ${sortDirection}`;

    // Support fetching all records by using a very high limit
    const actualLimit = parseInt(limit);
    const usePagination = actualLimit < 10000;
    
    if (usePagination) {
      const offset = (parseInt(page) - 1) * actualLimit;
      params.push(actualLimit, offset);
      query += ` LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    }

    const result = await pool.query(query, params);

    res.json({
      devices: result.rows,
      pagination: {
        total: totalRecords,
        page: parseInt(page),
        limit: actualLimit,
        totalPages: Math.ceil(totalRecords / actualLimit)
      }
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch devices' });
  }
};

const getDeviceByMac = async (req, res) => {
  try {
    const { mac } = req.params;
    const result = await pool.query('SELECT * FROM devices WHERE mac_address = $1', [mac]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Device not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch device' });
  }
};

const createDevice = async (req, res) => {
  try {
    const {
      mac_address,
      model_name,
      model_alias,
      model_type,
      device_type,
      vendor,
      rack,
      location_scope,
      location_site,
      placement_type,
      team_name,
      current_team,
      usage_purpose,
      primary_owner,
      current_user,
      utilization_week_7,
      utilization_week_8,
      automation_filter,
      infra_tickets,
      device_repurpose,
      working_status = 'Unknown',
      comments
    } = req.body;

    if (!WORKING_STATUSES.includes(working_status)) {
      return res.status(400).json({ error: WORKING_STATUS_ERROR });
    }

    const result = await pool.query(
      `INSERT INTO devices (
        mac_address, model_name, model_alias, model_type, device_type, vendor, rack,
        location_scope, location_site, placement_type, team_name, current_team, usage_purpose,
        primary_owner, "current_user", utilization_week_7, utilization_week_8, automation_filter,
        infra_tickets, device_repurpose, working_status, comments
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
      RETURNING *`,
      [
        mac_address, model_name, model_alias, model_type, device_type, vendor, rack,
        location_scope, location_site, placement_type, team_name, current_team, usage_purpose,
        primary_owner, current_user, utilization_week_7, utilization_week_8, automation_filter,
        infra_tickets, device_repurpose, working_status, comments
      ]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Device with this MAC address already exists' });
    }
    res.status(500).json({ error: 'Failed to create device' });
  }
};

const updateDevice = async (req, res) => {
  try {
    const { mac } = req.params;
    const fields = req.body;

    if (Object.prototype.hasOwnProperty.call(fields, 'working_status') &&
        !WORKING_STATUSES.includes(fields.working_status)) {
      return res.status(400).json({ error: WORKING_STATUS_ERROR });
    }

    const allowedFields = [
      'model_name', 'model_alias', 'model_type', 'device_type', 'vendor', 'rack',
      'location_scope', 'location_site', 'placement_type', 'current_team',
      'usage_purpose', 'current_user', 'utilization_week_7', 'utilization_week_8',
      'automation_filter', 'infra_tickets', 'device_repurpose', 'working_status', 'comments'
    ];

    // Fetch current record for audit comparison
    const currentResult = await pool.query('SELECT * FROM devices WHERE mac_address = $1', [mac]);
    if (currentResult.rows.length === 0) {
      return res.status(404).json({ error: 'Device not found' });
    }
    const oldRecord = currentResult.rows[0];

    const updates = [];
    const values = [];
    const fieldsToAudit = {};
    let paramCount = 1;

    Object.keys(fields).forEach(field => {
      if (allowedFields.includes(field)) {
        const colName = field === 'current_user' ? '"current_user"' : field;
        updates.push(`${colName} = $${paramCount}`);
        values.push(fields[field]);
        fieldsToAudit[field] = fields[field];
        paramCount++;
      }
    });

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid fields to update' });
    }

    const changedFields = getChangedFields(oldRecord, fieldsToAudit);
    paramCount = applyFieldLocking(changedFields, updates, values, paramCount);

    updates.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(mac);

    const query = `UPDATE devices SET ${updates.join(', ')} WHERE mac_address = $${paramCount} RETURNING *`;
    const result = await pool.query(query, values);

    // Log audit changes
    const updatedBy = req.user?.fullName || req.user?.ntid || 'ADMIN';
    await logAuditChanges(mac, changedFields, updatedBy);

    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update device' });
  }
};

// POC/ADMIN-only update endpoint - restricted fields only
const updateDeviceByPOC = async (req, res) => {
  try {
    const { mac } = req.params;
    const { current_user, current_team, usage_purpose, placement_type, location_site, device_repurpose, working_status, comments } = req.body;

    if (Object.prototype.hasOwnProperty.call(req.body, 'working_status') &&
        !WORKING_STATUSES.includes(working_status)) {
      return res.status(400).json({ error: WORKING_STATUS_ERROR });
    }

    // Fetch current record for audit comparison
    const currentResult = await pool.query('SELECT * FROM devices WHERE mac_address = $1', [mac]);
    if (currentResult.rows.length === 0) {
      return res.status(404).json({ error: 'Device not found' });
    }
    const oldRecord = currentResult.rows[0];

    const updates = [];
    const values = [];
    const fieldsToAudit = {};
    let paramCount = 1;

    // Only update fields that are provided and allowed
    if (current_user !== undefined) {
      updates.push(`"current_user" = $${paramCount}`);
      values.push(current_user);
      fieldsToAudit.current_user = current_user;
      paramCount++;
    }
    if (current_team !== undefined) {
      updates.push(`current_team = $${paramCount}`);
      values.push(current_team);
      fieldsToAudit.current_team = current_team;
      paramCount++;
    }
    if (usage_purpose !== undefined) {
      updates.push(`usage_purpose = $${paramCount}`);
      values.push(usage_purpose);
      fieldsToAudit.usage_purpose = usage_purpose;
      paramCount++;
    }
    if (placement_type !== undefined) {
      updates.push(`placement_type = $${paramCount}`);
      values.push(placement_type);
      fieldsToAudit.placement_type = placement_type;
      paramCount++;
    }
    if (location_site !== undefined) {
      updates.push(`location_site = $${paramCount}`);
      values.push(location_site);
      fieldsToAudit.location_site = location_site;
      paramCount++;
    }
    if (device_repurpose !== undefined) {
      updates.push(`device_repurpose = $${paramCount}`);
      values.push(device_repurpose);
      fieldsToAudit.device_repurpose = device_repurpose;
      paramCount++;
    }
    if (working_status !== undefined) {
      updates.push(`working_status = $${paramCount}`);
      values.push(working_status);
      fieldsToAudit.working_status = working_status;
      paramCount++;
    }
    if (comments !== undefined) {
      updates.push(`comments = $${paramCount}`);
      values.push(comments);
      fieldsToAudit.comments = comments;
      paramCount++;
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid fields to update' });
    }

    const changedFields = getChangedFields(oldRecord, fieldsToAudit);
    paramCount = applyFieldLocking(changedFields, updates, values, paramCount);

    // Always update the timestamp
    updates.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(mac);

    const query = `UPDATE devices SET ${updates.join(', ')} WHERE mac_address = $${paramCount} RETURNING *`;
    const result = await pool.query(query, values);

    // Log audit changes
    const updatedBy = req.user?.fullName || req.user?.ntid || 'POC';
    await logAuditChanges(mac, changedFields, updatedBy);

    res.json({
      success: true,
      message: 'Device updated successfully',
      device: result.rows[0]
    });
  } catch (error) {
    console.error('POC update error:', error.message);
    res.status(500).json({ error: 'Failed to update device' });
  }
};

const deleteDevice = async (req, res) => {
  try {
    const { mac } = req.params;
    const deletedBy = req.user?.ntid || req.user?.email || 'unknown';

    const existing = await pool.query('SELECT * FROM devices WHERE mac_address = $1', [mac]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Device not found' });
    }

    await pool.query(
      `INSERT INTO device_audit_log (mac_address, field_name, old_value, new_value, updated_by)
       VALUES ($1, 'deleted', 'exists', null, $2)`,
      [mac, deletedBy]
    );

    await pool.query('DELETE FROM devices WHERE mac_address = $1', [mac]);

    res.json({ message: 'Device deleted successfully' });
  } catch (error) {
    console.error('Delete device error:', error.message);
    res.status(500).json({ error: 'Failed to delete device' });
  }
};

const getStatistics = async (req, res) => {
  try {
    const totalDevices = await pool.query('SELECT COUNT(*) FROM devices');
    const devicesByType = await pool.query(
      'SELECT device_type, COUNT(*) as count FROM devices GROUP BY device_type'
    );
    const devicesByVendor = await pool.query(
      'SELECT vendor, COUNT(*) as count FROM devices GROUP BY vendor ORDER BY count DESC LIMIT 10'
    );
    const devicesByTeam = await pool.query(
      'SELECT team_name, COUNT(*) as count FROM devices WHERE team_name IS NOT NULL GROUP BY team_name ORDER BY count DESC'
    );
    const devicesByPlacementType = await pool.query(
      'SELECT placement_type, COUNT(*) as count FROM devices WHERE placement_type IS NOT NULL GROUP BY placement_type ORDER BY count DESC'
    );

    res.json({
      total: parseInt(totalDevices.rows[0].count),
      byType: devicesByType.rows,
      byVendor: devicesByVendor.rows,
      byTeam: devicesByTeam.rows,
      byPlacementType: devicesByPlacementType.rows
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch statistics' });
  }
};

const getFilterOptions = async (req, res) => {
  try {
    const vendors = await pool.query(
      'SELECT DISTINCT vendor FROM devices WHERE vendor IS NOT NULL ORDER BY vendor'
    );
    const teams = await pool.query(
      'SELECT DISTINCT team_name FROM devices WHERE team_name IS NOT NULL ORDER BY team_name'
    );
    const deviceTypes = await pool.query(
      'SELECT DISTINCT device_type FROM devices ORDER BY device_type'
    );
    const locations = await pool.query(
      'SELECT DISTINCT location_site FROM devices WHERE location_site IS NOT NULL ORDER BY location_site'
    );

    res.json({
      vendors: vendors.rows.map(r => r.vendor),
      teams: teams.rows.map(r => r.team_name),
      deviceTypes: deviceTypes.rows.map(r => r.device_type),
      locations: locations.rows.map(r => r.location_site),
      workingStatuses: WORKING_STATUSES
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch filter options' });
  }
};

const getAuditLog = async (req, res) => {
  try {
    const { mac } = req.params;
    const result = await pool.query(
      'SELECT * FROM device_audit_log WHERE mac_address = $1 ORDER BY updated_at DESC',
      [mac]
    );
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch audit log' });
  }
};

module.exports = {
  getDevices,
  getDeviceByMac,
  createDevice,
  updateDevice,
  updateDeviceByPOC,
  deleteDevice,
  getStatistics,
  getFilterOptions,
  getAuditLog
};
