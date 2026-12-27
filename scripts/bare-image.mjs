/** Picture data only: drops colour profiles and anything else the browser writes into the file. */
export function bare(file) {
  const kept = [];
  if (file.toString('latin1', 0, 4) === 'RIFF') {
    for (let at = 12; at < file.length; ) {
      const end = at + 8 + file.readUInt32LE(at + 4) + (file.readUInt32LE(at + 4) & 1);
      const name = file.toString('latin1', at, at + 4);
      const chunk = file.subarray(at, end);
      // The header says which extras follow; only transparency stays.
      if (name === 'VP8X') chunk[8] &= 0x10;
      if (['VP8X', 'ALPH', 'VP8 ', 'VP8L'].includes(name)) kept.push(chunk);
      at = end;
    }
    const head = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
    head.writeUInt32LE(4 + kept.reduce((sum, chunk) => sum + chunk.length, 0), 4);
    return Buffer.concat([head, ...kept]);
  }
  let at = 2;
  for (; file[at + 1] !== 0xda; at += 2 + file.readUInt16BE(at + 2)) {
    const isExtra = (file[at + 1] > 0xe0 && file[at + 1] <= 0xef) || file[at + 1] === 0xfe;
    if (!isExtra) kept.push(file.subarray(at, at + 2 + file.readUInt16BE(at + 2)));
  }
  return Buffer.concat([file.subarray(0, 2), ...kept, file.subarray(at)]);
}
