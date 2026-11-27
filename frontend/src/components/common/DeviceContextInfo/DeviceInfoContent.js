import React from 'react';

// Metadata fields shown alongside comments, in priority order.
// Fields with no value on a given device are skipped automatically.
const METADATA_FIELDS = [
  { key: 'usage_purpose', label: 'Usage Purpose' },
  { key: 'device_repurpose', label: 'Device Repurpose' },
  { key: 'placement_type', label: 'Placement Type' },
  { key: 'current_team', label: 'Current Team' },
  { key: 'team_name', label: 'Primary Team' },
  { key: 'location_site', label: 'Location' },
  { key: 'rack', label: 'Rack' },
  { key: 'infra_tickets', label: 'INFRA Tickets' }
];

function hasValue(value) {
  return value !== null && value !== undefined && String(value).trim() !== '';
}

/**
 * Shared, read-only renderer for a device's comments and metadata.
 * Used by both the hover popover and the persistent info panel so the
 * presentation logic lives in exactly one place.
 */
function DeviceInfoContent({ device, compact = false }) {
  if (!device) {
    return <p className="device-info-empty">No device information available.</p>;
  }

  const metadata = METADATA_FIELDS.filter((field) => hasValue(device[field.key]));
  const visibleMetadata = compact ? metadata.slice(0, 4) : metadata;
  const comments = hasValue(device.comments) ? device.comments : null;

  return (
    <div className="device-info-content">
      <div className="device-info-content-header">
        <span className="device-info-mac mono">{device.mac_address}</span>
        {device.model_name && <span className="device-info-model">{device.model_name}</span>}
      </div>

      <div className="device-info-section">
        <span className="device-info-section-label">Comments</span>
        {comments ? (
          <p className="device-info-comments">{comments}</p>
        ) : (
          <p className="device-info-empty">No comments added for this device.</p>
        )}
      </div>

      {visibleMetadata.length > 0 && (
        <div className="device-info-metadata">
          {visibleMetadata.map((field) => (
            <div className="device-info-row" key={field.key}>
              <span className="device-info-label">{field.label}</span>
              <span className="device-info-value">{device[field.key]}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default DeviceInfoContent;
