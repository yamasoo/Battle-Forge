/**
 * Pure image helpers for the media editor: file reading, sprite-sheet chroma-key cutting and portrait grid slicing.
 */


export function readFileAsDataUri(file: File, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > maxBytes) {
      reject(new Error(`檔案過大（${(file.size / 1024 / 1024).toFixed(1)} MB），建議小於 ${Math.round(maxBytes / 1024 / 1024)} MB 以利離線單檔匯出`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('讀取檔案失敗'));
    reader.readAsDataURL(file);
  });
}

export function sliceUnitSpritesWithChromaKey(
  dataUri: string,
  gridSize: 2 | 3,
  labels: string[],
  outSize = 128,
): Promise<Array<{ label: string; dataUri: string }>> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const cellW = img.naturalWidth / gridSize;
        const cellH = img.naturalHeight / gridSize;
        const trimX = cellW * 0.035;
        const trimY = cellH * 0.035;
        const workW = Math.max(64, Math.round(cellW - trimX * 2));
        const workH = Math.max(64, Math.round(cellH - trimY * 2));

        const workCanvas = document.createElement('canvas');
        workCanvas.width = workW;
        workCanvas.height = workH;
        const wg = workCanvas.getContext('2d', { willReadFrequently: true });

        const outCanvas = document.createElement('canvas');
        outCanvas.width = outSize;
        outCanvas.height = outSize;
        const og = outCanvas.getContext('2d');
        if (!wg || !og) throw new Error('無法建立 Canvas 去背環境');

        const results: Array<{ label: string; dataUri: string }> = [];
        let seq = 0;

        for (let r = 0; r < gridSize; r += 1) {
          for (let c = 0; c < gridSize; c += 1) {
            wg.clearRect(0, 0, workW, workH);
            wg.drawImage(
              img,
              c * cellW + trimX,
              r * cellH + trimY,
              Math.max(1, cellW - trimX * 2),
              Math.max(1, cellH - trimY * 2),
              0,
              0,
              workW,
              workH,
            );

            const imgData = wg.getImageData(0, 0, workW, workH);
            const px = imgData.data;

            // Sample corner pixels: detect chroma-key green screen OR uniform solid dark/light background
            const corners = [
              0,
              (workW - 1) * 4,
              (workH - 1) * workW * 4,
              ((workH - 1) * workW + (workW - 1)) * 4,
            ];
            let greenR = 0;
            let greenG = 0;
            let greenB = 0;
            let greenSamples = 0;
            let avgR = 0;
            let avgG = 0;
            let avgB = 0;
            for (const off of corners) {
              avgR += px[off];
              avgG += px[off + 1];
              avgB += px[off + 2];
              if (px[off + 1] > px[off] + 20 && px[off + 1] > px[off + 2] + 20) {
                greenR += px[off];
                greenG += px[off + 1];
                greenB += px[off + 2];
                greenSamples += 1;
              }
            }
            const isGreenMode = greenSamples >= 2;
            const bgR = isGreenMode ? greenR / greenSamples : avgR / corners.length;
            const bgG = isGreenMode ? greenG / greenSamples : avgG / corners.length;
            const bgB = isGreenMode ? greenB / greenSamples : avgB / corners.length;

            const isBgHard = (idx: number): boolean => {
              const r0 = px[idx];
              const g0 = px[idx + 1];
              const b0 = px[idx + 2];
              const distSq = (r0 - bgR) ** 2 + (g0 - bgG) ** 2 + (b0 - bgB) ** 2;
              if (isGreenMode) {
                const greenDom = g0 - Math.max(r0, b0);
                return greenDom > 26 || (greenDom > 14 && distSq < 9000);
              }
              return distSq <= 34 * 34;
            };

            const bgSoftAlpha = (idx: number): number | null => {
              if (isGreenMode) return null;
              const dr = px[idx] - bgR;
              const dg = px[idx + 1] - bgG;
              const db = px[idx + 2] - bgB;
              const d = Math.sqrt(dr * dr + dg * dg + db * db);
              if (d <= 34) return 0;
              if (d <= 64) return Math.round(((d - 34) / 30) * 255);
              return null;
            };

            // BFS flood-fill from all 4 edges so interior colors stay protected
            const visited = new Uint8Array(workW * workH);
            const queue = new Int32Array(workW * workH);
            let qHead = 0;
            let qTail = 0;
            const push = (x: number, y: number) => {
              const p = y * workW + x;
              if (visited[p]) return;
              const off = p * 4;
              if (isBgHard(off)) {
                visited[p] = 1;
                queue[qTail++] = p;
              } else {
                const softA = bgSoftAlpha(off);
                if (softA !== null) {
                  visited[p] = 1;
                  px[off + 3] = Math.min(px[off + 3], softA);
                }
              }
            };
            for (let x = 0; x < workW; x += 1) {
              push(x, 0);
              push(x, workH - 1);
            }
            for (let y = 0; y < workH; y += 1) {
              push(0, y);
              push(workW - 1, y);
            }
            while (qHead < qTail) {
              const p = queue[qHead++];
              px[p * 4 + 3] = 0;
              const x = p % workW;
              const y = (p - x) / workW;
              if (x > 0) push(x - 1, y);
              if (x + 1 < workW) push(x + 1, y);
              if (y > 0) push(x, y - 1);
              if (y + 1 < workH) push(x, y + 1);
            }

            // Soft green despill on remaining edge pixels (chroma-key green mode only)
            if (isGreenMode) {
              for (let i = 0; i < workW * workH; i += 1) {
                const off = i * 4;
                if (px[off + 3] === 0) continue;
                const maxRB = Math.max(px[off], px[off + 2]);
                if (px[off + 1] > maxRB + 12) {
                  px[off + 1] = Math.round((px[off + 1] + maxRB) * 0.5);
                }
              }
            }

            wg.putImageData(imgData, 0, 0);

            // Supersample downscale to crisp 128x128 transparent PNG
            og.clearRect(0, 0, outSize, outSize);
            og.imageSmoothingEnabled = true;
            og.imageSmoothingQuality = 'high';
            og.drawImage(workCanvas, 0, 0, workW, workH, 0, 0, outSize, outSize);

            const label = labels[seq] || `unit_${String(seq + 1).padStart(2, '0')}`;
            results.push({ label, dataUri: outCanvas.toDataURL('image/png') });
            seq += 1;
          }
        }
        resolve(results);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('無法載入生成的單位精靈圖進行去背切割'));
    img.src = dataUri;
  });
}

export function slicePortraitDataUri(
  dataUri: string,
  gridSize: 3 | 4,
  prefix: string,
): Promise<Array<{ label: string; dataUri: string }>> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const cellW = img.naturalWidth / gridSize;
        const cellH = img.naturalHeight / gridSize;
        const trimX = cellW * 0.025;
        const trimY = cellH * 0.025;
        const outSize = 256;
        const canvas = document.createElement('canvas');
        canvas.width = outSize;
        canvas.height = outSize;
        const g = canvas.getContext('2d');
        if (!g) throw new Error('無法建立 Canvas 切圖環境');
        const results: Array<{ label: string; dataUri: string }> = [];
        let seq = 1;
        for (let r = 0; r < gridSize; r += 1) {
          for (let c = 0; c < gridSize; c += 1) {
            g.clearRect(0, 0, outSize, outSize);
            g.drawImage(
              img,
              c * cellW + trimX,
              r * cellH + trimY,
              Math.max(1, cellW - trimX * 2),
              Math.max(1, cellH - trimY * 2),
              0,
              0,
              outSize,
              outSize,
            );
            results.push({
              label: `${prefix || '頭像'}_${String(seq).padStart(2, '0')}.png`,
              dataUri: canvas.toDataURL('image/png'),
            });
            seq += 1;
          }
        }
        resolve(results);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('無法載入生成的頭像網格圖進行切圖'));
    img.src = dataUri;
  });
}

/** Generic equal-grid slicer (e.g. 4x4 item icons -> 128x128, 2x2 terrain tiles -> 256x256). */
export function sliceGridDataUri(
  dataUri: string,
  gridSize: 2 | 3 | 4,
  outSize: number,
  trimRatio: number,
  labels: string[],
  prefix = 'tile',
): Promise<Array<{ label: string; dataUri: string }>> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const cellW = img.naturalWidth / gridSize;
        const cellH = img.naturalHeight / gridSize;
        const trimX = cellW * trimRatio;
        const trimY = cellH * trimRatio;
        const canvas = document.createElement('canvas');
        canvas.width = outSize;
        canvas.height = outSize;
        const g = canvas.getContext('2d');
        if (!g) throw new Error('無法建立 Canvas 切圖環境');
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        const results: Array<{ label: string; dataUri: string }> = [];
        let idx = 0;
        for (let r = 0; r < gridSize; r += 1) {
          for (let c = 0; c < gridSize; c += 1) {
            g.clearRect(0, 0, outSize, outSize);
            g.drawImage(
              img,
              c * cellW + trimX,
              r * cellH + trimY,
              Math.max(1, cellW - trimX * 2),
              Math.max(1, cellH - trimY * 2),
              0,
              0,
              outSize,
              outSize,
            );
            const rawLabel = labels[idx] || `${prefix}_${String(idx + 1).padStart(2, '0')}`;
            results.push({
              label: rawLabel.endsWith('.png') ? rawLabel : `${rawLabel}.png`,
              dataUri: canvas.toDataURL('image/png'),
            });
            idx += 1;
          }
        }
        resolve(results);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('無法載入網格圖進行切塊'));
    img.src = dataUri;
  });
}
