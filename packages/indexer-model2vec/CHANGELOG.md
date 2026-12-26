# @statewalker/indexer-model2vec

## 0.1.0

### Minor Changes

- 9ace2b5: Reads multilingual models (blink-multilingual-64M): their Chinese and Japanese words, and words cut
  at a length. The files of a converted model have a new format, `model2vec-int8/2`: convert again.
- f9fc2c9: New package: text embeddings from model2vec models in plain TypeScript, so that a vector sub-index
  can be filled and searched with no language model and no network.

### Patch Changes

- Updated dependencies
  - @statewalker/indexer-api@0.1.6
