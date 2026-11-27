import React, { memo } from 'react';
import { DeviceInfoPopover } from '../../common/DeviceContextInfo';

const DeviceTableRow = memo(({ device, index, onSelect }) => {
  return (
    <tr
      className="device-row"
      style={{ animationDelay: `${index * 30}ms` }}
      onClick={onSelect}
    >
      <td className="device-id mono">
        <DeviceInfoPopover device={device}>{device.mac_address}</DeviceInfoPopover>
      </td>
      <td>
        <span className="device-type-badge">{device.device_type}</span>
      </td>
      <td>{device.model_type || '-'}</td>
      <td>{device.vendor}</td>
      <td>{device.team_name}</td>
      <td>{device.location_site}</td>
      <td>{device.working_status}</td>
      <td>
        <button
          className="action-btn"
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
        >
          View →
        </button>
      </td>
    </tr>
  );
});

DeviceTableRow.displayName = 'DeviceTableRow';

const DeviceTable = memo(({ 
  devices, 
  sortBy, 
  sortOrder, 
  onSort, 
  onDeviceSelect 
}) => {
  const renderSortIndicator = (column) => {
    if (sortBy === column) {
      return sortOrder === 'asc' ? ' ↑' : ' ↓';
    }
    return '';
  };

  return (
    <div className="devices-table-container glass-panel">
      <table className="devices-table">
        <colgroup>
          <col style={{ width: '17%' }} />
          <col style={{ width: '8%' }} />
          <col style={{ width: '18%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '13%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '8%' }} />
        </colgroup>
        <thead>
          <tr>
            <th onClick={() => onSort('mac_address')}>
              MAC Address{renderSortIndicator('mac_address')}
            </th>
            <th onClick={() => onSort('device_type')}>
              Type{renderSortIndicator('device_type')}
            </th>
            <th onClick={() => onSort('model_type')}>
              Model Type{renderSortIndicator('model_type')}
            </th>
            <th onClick={() => onSort('vendor')}>
              Vendor{renderSortIndicator('vendor')}
            </th>
            <th onClick={() => onSort('team_name')}>
              Primary Team{renderSortIndicator('team_name')}
            </th>
            <th onClick={() => onSort('location_site')}>
              Location{renderSortIndicator('location_site')}
            </th>
            <th onClick={() => onSort('working_status')}>
              Working Status{renderSortIndicator('working_status')}
            </th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {devices.length === 0 ? (
            <tr>
              <td colSpan="8" style={{ textAlign: 'center', padding: '40px' }}>
                No devices found
              </td>
            </tr>
          ) : (
            devices.map((device, index) => (
              <DeviceTableRow
                key={device.mac_address}
                device={device}
                index={index}
                onSelect={() => onDeviceSelect(device)}
              />
            ))
          )}
        </tbody>
      </table>
    </div>
  );
});

DeviceTable.displayName = 'DeviceTable';

export default DeviceTable;
