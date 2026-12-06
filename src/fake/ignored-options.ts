/**
 * Options the replica is known to accept and then ignore, where Chrome doesn't: by function
 * (FunctionSchema.key), the option, and what the replica does instead. Using one fails with
 * UnsupportedError, whatever allowUnverified says: opting in can't make the replica honor it.
 *
 * Only options with evidence belong here: a recording, or code that plainly drops the option.
 * An untested option isn't ignored because it is untested. Each must be in
 * untested-options.json (the coverage gate checks): a recording that uses one would be
 * evidence of what it does. When the replica implements one, record a case that uses it and
 * take it off this list.
 */
export const ignoredOptions: Readonly<Record<string, Readonly<Record<string, string>>>> = {};
