import { installBrowserToolkit as installPinnedToolkit } from './catalog-pinned.mjs';
import { setBrowserOnlyContract } from '../../scripts/browser-scope.mjs';

export * from './catalog-pinned.mjs';
export async function installBrowserToolkit(client, root, task) {
  const toolkit = await installPinnedToolkit(client, root);
  const scope = await setBrowserOnlyContract(client, task.id);
  return { ...toolkit, scope };
}
