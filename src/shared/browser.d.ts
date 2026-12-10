// Chrome-only browser APIs that TypeScript's DOM types leave out. Types only: nothing loads this file.

interface NetworkInformation extends EventTarget {
	readonly type?: string;
	readonly effectiveType?: string;
	readonly downlink?: number;
	readonly downlinkMax?: number;
	readonly rtt?: number;
}

interface NavigatorUAData {
	readonly mobile: boolean;
}

interface Navigator {
	readonly connection?: NetworkInformation;
	readonly deviceMemory?: number;
	readonly userAgentData?: NavigatorUAData;
}

interface Performance {
	readonly memory?: {
		readonly jsHeapSizeLimit: number;
		readonly totalJSHeapSize: number;
		readonly usedJSHeapSize: number;
	};
}

interface Screen {
	readonly top?: number;
	readonly left?: number;
	readonly availTop?: number;
	readonly availLeft?: number;
}
