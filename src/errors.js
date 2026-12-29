// The three kinds of failure this game can have. RuleError and EngineError mean
// a bug: the page says so and offers a way on (session.js). SavedDataError
// means what was stored can't be used: it's dropped (saved.js).
export class RuleError extends Error { name = 'RuleError'; }
export class EngineError extends Error { name = 'EngineError'; }
export class SavedDataError extends Error { name = 'SavedDataError'; }
