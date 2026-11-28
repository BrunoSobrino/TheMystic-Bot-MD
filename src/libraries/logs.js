const stdouts = [];
let _isModified = false;
let oldWrite = null;

export const disable = () => {
  _isModified = false;
  if (oldWrite) {
    process.stdout.write = oldWrite;
    oldWrite = null;
  }
};

export default (maxLength = 200) => {
  if (_isModified) return { disable, isModified: _isModified, logs };
  oldWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, encoding, callback) => {
    stdouts.push(Buffer.from(chunk, encoding));
    oldWrite(chunk, encoding, callback);
    if (stdouts.length > maxLength) stdouts.shift();
  };
  _isModified = true;
  return { disable, isModified: _isModified, logs };
};

export { _isModified as isModified };
export function logs() {
  return Buffer.concat(stdouts);
}

