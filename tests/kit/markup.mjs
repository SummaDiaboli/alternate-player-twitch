// Reads the extension's HTML and CSS by structure, so tests don't depend on how the files are formatted.
import { readFileSync } from 'node:fs';
import { parse } from 'parse5';
import postcss from 'postcss';

const cache = new Map();

function cached(key, build) {
	if (!cache.has(key)) {
		cache.set(key, build());
	}
	return cache.get(key);
}

/**
 * The element as compact markup with unquoted attributes, like `<p data-i18n=F1632>`.
 * @param {HtmlElement} element
 */
export function openingTag(element) {
	const attrs = Object.entries(element.attrs).map(([ name, value ]) => value === '' ? name : /[\s"'=<>`]/.test(value) ? `${name}="${value}"` : `${name}=${value}`);
	return `<${[ element.tag, ...attrs ].join(' ')}>`;
}

const voidElements = new Set([ 'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr' ]);

/**
 * An HTML file as compact markup: unquoted attributes where possible, every closing tag written,
 * empty SVG elements closed with ` />`, and whitespace between tags dropped. The same text whatever the formatting.
 * @param {string} file
 */
export function compactHtml(file) {
	return cached(`compact:${file}`, () => {
		const write = node => {
			if (node.nodeName === '#text') {
				const text = node.value.replace(/\s+/g, ' ');
				return text.trim() === '' ? '' : text.trim();
			}
			if (node.nodeName === '#comment' || node.nodeName === '#documentType') {
				return '';
			}
			const children = ((node.content || node).childNodes || []).map(write).join('');
			if (!node.tagName) {
				return children;
			}
			const element = {
				tag: node.tagName,
				attrs: Object.fromEntries(node.attrs.map(attr => [ attr.prefix ? `${attr.prefix}:${attr.name}` : attr.name, attr.value ])),
			};
			const tag = openingTag(element);
			if (voidElements.has(node.tagName)) {
				return tag;
			}
			if (node.namespaceURI === 'http://www.w3.org/2000/svg' && children === '') {
				return `${tag.slice(0, -1)} />`;
			}
			return `${tag}${children}</${node.tagName}>`;
		};
		return write(parse(readFileSync(file, 'utf8')));
	});
}

function squashValue(value, isSelector = false) {
	return value
		.replace(/\s+/g, ' ')
		.replace(isSelector ? /\s*([,>+~{}:;])\s*/g : /\s*([,{}:;*/])\s*/g, '$1')
		.replace(/\(\s+/g, '(')
		.replace(/\s+\)/g, ')')
		.replace(/\[([\w-]+)([*^$|~]?=)"([^"]*)"\]/g, '[$1$2$3]')
		.replace(/(^|[\s,(:+)/-])0\.(\d)/g, '$1.$2')
		.replace(/"/g, '\'')
		.trim();
}

/**
 * A CSS file as one compact line, `selector{property:value;…}`: the same text whatever the formatting.
 * Attribute selectors are unquoted and leading zeros dropped, so `[type=color]` and `.5em` match.
 * @param {string} file
 */
export function cssText(file) {
	return cached(`css:${file}`, () => {
		const write = container => container.nodes.map(node => {
			if (node.type === 'rule') {
				return `${squashValue(node.selector, true)}{${node.nodes.filter(child => child.type === 'decl').map(writeDeclaration).join(';')}}`;
			}
			if (node.type === 'atrule') {
				return `@${node.name} ${squashValue(node.params)}${node.nodes ? `{${write(node)}}` : ';'}`;
			}
			return '';
		}).join('');
		const writeDeclaration = decl => `${decl.prop}:${squashValue(decl.value)}${decl.important ? '!important' : ''}`;
		return write(postcss.parse(readFileSync(file, 'utf8')));
	});
}
