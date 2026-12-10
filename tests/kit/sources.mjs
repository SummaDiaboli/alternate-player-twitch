// The first-party sources and markup that source-checking tests read, loaded once.
import { read } from '../harness.mjs';
import { compactHtml, cssText } from './markup.mjs';
import { BACKGROUND_ENTRY_JS, CONTENT_ENTRY_JS, CONTENT_MAIN_JS, CONTENT_RUNTIME_JS, PLAYER_ENTRY_JS, PLAYER_RUNTIME_JS, SHARED_RUNTIME_JS } from '../contracts.mjs';

export const html = compactHtml('player.html') + '\n' + compactHtml('report.html');
export const player = read(PLAYER_ENTRY_JS);
export const workerAdapter = read('src/player/workerAdapter.js');
export const stringLiterals = source => [...source.matchAll(/'([^'\r\n]*)'|"([^"\r\n]*)"|`([^`]*)`/g)].map(match => match[1] ?? match[2] ?? match[3]);
export const content = read(CONTENT_ENTRY_JS);
export const contentSources = [ content, read(CONTENT_MAIN_JS), ...CONTENT_RUNTIME_JS.filter(path => path.startsWith('src/content/')).map(read) ];
export const contentCode = contentSources.join('\n');
export const background = read(BACKGROUND_ENTRY_JS);
export const css = cssText('player.css');
export const manifest = JSON.parse(read('manifest.json'));
export const sharedSources = SHARED_RUNTIME_JS.map(read);
export const playerModuleSources = PLAYER_RUNTIME_JS.filter(path => path.startsWith('src/player/')).map(read);
export const playerSources = [ player, ...playerModuleSources ];
export const playerCode = playerSources.join('\n');
export function htmlIds(source) {
	return new Set([...source.matchAll(/\bid=(?:"([^"]+)"|'([^"]+)'|([^\s>]+))/g)].map(match => match[1] || match[2] || match[3]));
}
