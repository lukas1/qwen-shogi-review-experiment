# YaneuraOu WASM build

- Engine: YaneuraOu NNUE 9.96git, "32WASM TOURNAMENT" edition (halfKP.noeval)
- Upstream: https://github.com/yaneurao/YaneuraOu (GPL-3.0 — see LICENSE-YaneuraOu)
- Built with YaneuraOu's own WASM build tooling (tools/build in the upstream repo)
- `eval/nn.bin`: NNUE evaluation network distributed with YaneuraOu releases
- `yaneuraou.halfkp.noeval.worker.js` is required at runtime: the module spawns
  a worker thread that loads it from the same directory.
