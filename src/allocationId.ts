// Browsers can omit randomUUID on private HTTP origins, including Tailscale.
export const newAllocationId = () =>
  crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join("-");
