import React, { useState } from 'react';
import DeviceInfoContent from './DeviceInfoContent';

/**
 * Persistent (click-to-view, not hover) comments/info panel for the Device
 * Info page. Stays visible once shown - including after the cursor moves
 * away - until the user explicitly closes it. Selecting a different device
 * automatically updates the panel and re-opens it if it was previously closed.
 */
function DeviceInfoPanel({ device }) {
  const [closedForMac, setClosedForMac] = useState(null);

  if (!device) return null;

  // Comparing against the currently selected device's MAC means a newly
  // selected device is never considered "closed", even if a different
  // device's panel was closed earlier.
  const isClosed = closedForMac === device.mac_address;

  return (
    <div className="device-info-panel glass-panel">
      <div className="device-info-panel-header">
        <h3 className="panel-title">💬 Comments &amp; Info</h3>
        {!isClosed && (
          <button
            type="button"
            className="device-info-panel-close"
            aria-label="Close comments and info panel"
            onClick={() => setClosedForMac(device.mac_address)}
          >
            ✕
          </button>
        )}
      </div>

      {isClosed ? (
        <button
          type="button"
          className="device-info-panel-reopen"
          onClick={() => setClosedForMac(null)}
        >
          Show comments &amp; info
        </button>
      ) : (
        <DeviceInfoContent device={device} />
      )}
    </div>
  );
}

export default DeviceInfoPanel;
