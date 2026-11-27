import React from 'react';
import HoverPopover from './HoverPopover';
import DeviceInfoContent from './DeviceInfoContent';

/**
 * Hover-triggered device info popover. Wraps a device name/MAC/identifier
 * element anywhere in the portal (Explorer, Dashboard, drill-downs, etc.)
 * and shows its comments and metadata on hover; disappears when the
 * cursor/focus moves away.
 */
function DeviceInfoPopover({ device, children, className = '' }) {
  if (!device) {
    return <>{children}</>;
  }

  return (
    <HoverPopover
      className={className}
      content={<DeviceInfoContent device={device} compact />}
    >
      {children}
    </HoverPopover>
  );
}

export default DeviceInfoPopover;
