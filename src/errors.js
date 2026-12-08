// One class per refusal, each with a stable code and the process exit status it
// produces (contracts/cli.md, architecture.md § Error Model). A refusal is thrown
// by the detector and mapped to stderr plus an exit code in exactly one place:
// src/cli.js. Every refusal writes no artifact.

export class CodetriageError extends Error {
  constructor(code, message, { value = '', repair = '' } = {}) {
    super(message);
    this.name = 'CodetriageError';
    this.code = code;
    this.value = value;
    this.repair = repair;
    this.exit = 2;
  }
}

// The path argument is not a directory, or cannot be read (E_NO_INPUT, exit 2).
export class NoInputError extends CodetriageError {
  constructor(target, message) {
    super('E_NO_INPUT', message ?? `the path is not a readable directory: ${target}`, { value: target });
    this.name = 'NoInputError';
  }
}

// The subcommand or a flag is unknown, or a flag lacks its value (E_USAGE, exit 2).
export class UsageError extends CodetriageError {
  constructor(message) {
    super('E_USAGE', message);
    this.name = 'UsageError';
  }
}

// The configuration file is unparsable or names something unknown (E_CONFIG, exit 2).
export class ConfigError extends CodetriageError {
  constructor(message) {
    super('E_CONFIG', message);
    this.name = 'ConfigError';
  }
}

// Two enabled analyzers claim one field for one language (E_REGISTRY_CONFLICT, exit 2).
export class RegistryConflictError extends CodetriageError {
  constructor(message) {
    super('E_REGISTRY_CONFLICT', message);
    this.name = 'RegistryConflictError';
  }
}

// An artifact cannot be written into the directory --out names (E_WRITE, exit 2).
export class WriteError extends CodetriageError {
  constructor(message, { value = '' } = {}) {
    super('E_WRITE', message, { value });
    this.name = 'WriteError';
  }
}
