// The countdown on the "Ad break" card, shown when every backup stream has an ad too. The
// playlist says how many seconds are left every couple of seconds; in between, it counts down on
// its own.

/**
 * @param {() => number} now The clock, in ms.
 * @param {(code: string, substitution?: string) => string} getText Looks up a message.
 */
export function createAdBreakCountdown(now, getText) {
	let endMs = NaN;
	return {
		/** @param {number} seconds Seconds left, or NaN when unknown. */
		setRemaining(seconds) {
			endMs = now() + seconds * 1e3;
		},
		clear() {
			endMs = NaN;
		},
		getText() {
			const seconds = Math.ceil((endMs - now()) / 1e3);
			return seconds > 0 ? getText('F1642', String(seconds)) : getText('F1643');
		}
	};
}
