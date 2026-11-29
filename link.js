// A built line as text for a link: the list of parts and the operator panel, never any program.
// It is the JSON of a layout file (line_file.js), compressed. A link can also carry that JSON as it
// is, behind #json= (main.js). It travels behind "#", which a browser does not send to the server.
// What comes out of a link is only data; the builder and the panel check every value.
const LONGEST = 100000;    // characters of the opened text

const toText = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const toBytes = (text) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

async function through(bytes, stream, most) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const pieces = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > most) throw new Error('too long');
    pieces.push(value);
  }
  return new Uint8Array(await new Blob(pieces).arrayBuffer());
}

// data: { layout, panel }
export async function packLine(data) {
  // "v" keeps a new link readable for an older copy of the page
  const plain = new TextEncoder().encode(JSON.stringify({ v: 1, version: 1, layout: data.layout, panel: data.panel ?? [] }));
  if (typeof CompressionStream === 'function') return `z${toText(await through(plain, new CompressionStream('deflate-raw'), LONGEST))}`;
  return `j${toText(plain)}`;
}

// the text behind "#line=" -> { layout, panel }, or null when it cannot be read
export async function unpackLine(text) {
  try {
    if (typeof text !== 'string' || text.length > LONGEST) return null;
    let bytes = toBytes(text.slice(1));
    if (text[0] === 'z') bytes = await through(bytes, new DecompressionStream('deflate-raw'), LONGEST);
    else if (text[0] !== 'j') return null;
    const data = JSON.parse(new TextDecoder().decode(bytes));
    // "version" as in a layout file; links made before it have "v" only
    if ((data?.version ?? data?.v) !== 1 || !Array.isArray(data.layout?.parts)) return null;
    return { layout: data.layout, panel: Array.isArray(data.panel) ? data.panel : [] };
  } catch {
    return null;
  }
}
