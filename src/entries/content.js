// @ts-check
'use strict';

// Content scripts cannot be ES modules, so this classic script loads the module that does the work.
import(chrome.runtime.getURL('src/entries/content-main.js')).catch(error => console.error('[content.js] Failed to load', error));
