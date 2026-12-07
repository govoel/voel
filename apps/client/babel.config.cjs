/* oxlint-disable import/no-commonjs -- Metro loads Babel's configuration synchronously, so it can't be an ES module. */
module.exports = {
  presets: ['babel-preset-expo', ['@babel/preset-typescript', { allowDeclareFields: true }]],
};
