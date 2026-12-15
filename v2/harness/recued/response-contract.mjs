// An explicit caller option for separate JSON-contract qualification cohorts.
// Ordinary benchmark requests keep the same chat.send fields.
export function responseContractRequest(config) {
  const contract = config.recuedResponseContract;
  if (contract === undefined) return {};
  if (!contract || typeof contract !== 'object' || Array.isArray(contract)
      || Object.keys(contract).length !== 1 || contract.type !== 'json_object') {
    throw new Error('recuedResponseContract must be exactly { "type": "json_object" }.');
  }
  return { response_contract: { type: 'json_object' } };
}
