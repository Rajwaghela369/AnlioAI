/** Each workspace has its own Cognee dataset. */
export function datasetNameFor(workspaceId: string): string {
  return `ws-${workspaceId}`;
}

/** Node-set tag that scopes memory to one customer. */
export function customerTag(customerDisplayKey: string): string {
  return `cust:${customerDisplayKey}`;
}
