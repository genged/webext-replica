/**
 * Chrome parses JSON strings handed to its APIs with serde_json, and rejects bad input with
 * serde's messages: "<what> at line L column C" (management/permission-warnings).
 *
 * This reader only finds the first error the way serde does; the value itself comes from
 * JSON.parse. Columns count UTF-8 bytes. A peek error points at the next byte (1-based), a
 * consume error at the bytes consumed so far on the line.
 */
export function serdeJsonError(text: string): string | undefined {
  const s = new TextEncoder().encode(text);
  let i = 0;
  let lineStart = 0;
  let line = 1;
  class Stop extends Error {}
  const at = (index: number) => `line ${line} column ${index - lineStart}`;
  const fail = (msg: string): never => {
    throw new Stop(`${msg} at ${at(i)}`);
  };
  const failPeek = (msg: string): never => {
    throw new Stop(`${msg} at ${at(Math.min(i + 1, s.length))}`);
  };
  const peek = (): number | undefined => s[i];
  const next = (): number | undefined => {
    const c = s[i];
    if (c === undefined) return undefined;
    i++;
    if (c === 0x0a) (line++, (lineStart = i));
    return c;
  };
  const ws = () => {
    while (i < s.length && (s[i] === 0x20 || s[i] === 0x09 || s[i] === 0x0a || s[i] === 0x0d)) next();
  };
  const ch = (c: string) => c.charCodeAt(0);
  const isDigit = (c: number | undefined) => c !== undefined && c >= 0x30 && c <= 0x39;

  const ident = (rest: string) => {
    for (const r of rest) {
      const c = next();
      if (c === undefined) fail('EOF while parsing a value');
      if (c !== ch(r)) fail('expected ident');
    }
  };
  const string = () => {
    next(); // "
    for (;;) {
      const c = next();
      if (c === undefined) fail('EOF while parsing a string');
      if (c === ch('"')) return;
      if (c! < 0x20) fail('control character (\\u0000-\\u001F) found while parsing a string');
      if (c === ch('\\')) {
        const e = next();
        if (e === undefined) fail('EOF while parsing a string');
        if (e === ch('u')) {
          for (let k = 0; k < 4; k++) {
            const h = next();
            if (h === undefined) fail('EOF while parsing a string');
            if (!/[0-9a-fA-F]/.test(String.fromCharCode(h!))) fail('invalid escape');
          }
        } else if (!'"\\/bfnrt'.includes(String.fromCharCode(e!))) fail('invalid escape');
      }
    }
  };
  const number = () => {
    if (peek() === ch('-')) next();
    if (!isDigit(peek())) fail('invalid number');
    if (peek() === ch('0')) next();
    else while (isDigit(peek())) next();
    if (peek() === ch('.')) {
      next();
      if (!isDigit(peek())) fail('invalid number');
      while (isDigit(peek())) next();
    }
    if (peek() === ch('e') || peek() === ch('E')) {
      next();
      if (peek() === ch('+') || peek() === ch('-')) next();
      if (!isDigit(peek())) fail('invalid number');
      while (isDigit(peek())) next();
    }
  };
  const value = (): void => {
    ws();
    const c = peek();
    if (c === undefined) failPeek('EOF while parsing a value');
    else if (c === ch('n')) (next(), ident('ull'));
    else if (c === ch('t')) (next(), ident('rue'));
    else if (c === ch('f')) (next(), ident('alse'));
    else if (c === ch('-') || isDigit(c)) number();
    else if (c === ch('"')) string();
    else if (c === ch('[')) list();
    else if (c === ch('{')) object();
    else failPeek('expected value');
  };
  const list = () => {
    next();
    ws();
    if (peek() === ch(']')) return void next();
    for (;;) {
      value();
      ws();
      const c = peek();
      if (c === ch(',')) {
        next();
        ws();
        if (peek() === ch(']')) failPeek('trailing comma');
      } else if (c === ch(']')) return void next();
      else if (c === undefined) failPeek('EOF while parsing a list');
      else failPeek('expected `,` or `]`');
    }
  };
  const object = () => {
    next();
    ws();
    if (peek() === ch('}')) return void next();
    for (;;) {
      const k = peek();
      if (k === undefined) failPeek('EOF while parsing an object');
      if (k !== ch('"')) failPeek('key must be a string');
      string();
      ws();
      const colon = peek();
      if (colon === undefined) failPeek('EOF while parsing an object');
      if (colon !== ch(':')) failPeek('expected `:`');
      next();
      value();
      ws();
      const c = peek();
      if (c === ch(',')) {
        next();
        ws();
        if (peek() === ch('}')) failPeek('trailing comma');
      } else if (c === ch('}')) return void next();
      else if (c === undefined) failPeek('EOF while parsing an object');
      else failPeek('expected `,` or `}`');
    }
  };
  try {
    value();
    ws();
    if (peek() !== undefined) failPeek('trailing characters');
    return undefined;
  } catch (e) {
    if (e instanceof Stop) return e.message;
    throw e;
  }
}
