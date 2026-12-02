# Credits

## 3D models and textures

No third-party 3D models, texture images, or audio are bundled in this game.

- The heavy dozer (tracks with linked shoes, curved blade, ROPS cab with glass, exhaust, lift and tilt rams) is built in code in `src/machines/dozer.ts` from Three.js geometry with PBR (metal/paint) materials. It was written for this project, so there is no outside license to carry.
- Ground, mud, rock, concrete, paint and sky textures are drawn at load time on a canvas in `src/textures.ts`. No image files are downloaded.
- A glTF dozer from a CC0 pack (Kenney, Quaternius, Poly Pizza) was not used on purpose: a single mesh would not let the blade pitch/tilt as separate parts, and it would add download weight on phones. If a CC0 model is added later, list its name, author, source URL and license here.

## Libraries

- [Three.js](https://threejs.org/) (MIT), including its `RoomEnvironment`, `RoundedBoxGeometry` and `BufferGeometryUtils` examples.
- [Vite](https://vitejs.dev/) (MIT) and [TypeScript](https://www.typescriptlang.org/) (Apache-2.0) for the build.
