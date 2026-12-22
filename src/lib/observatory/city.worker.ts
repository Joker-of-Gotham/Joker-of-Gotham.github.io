import { bakeCity } from "./city-blueprint";

const city = bakeCity();
const transfer: Transferable[] = [city.quay.buffer, city.canopyPositions.buffer, city.canopyColors.buffer, city.canopySizes.buffer];
for (const { buffer } of city.streets) {
  transfer.push(buffer.xyz.buffer, buffer.normals.buffer, buffer.indices.buffer);
  if (buffer.uvs) transfer.push(buffer.uvs.buffer);
}
self.postMessage(city, { transfer });
