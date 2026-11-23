export function hitsSprite(canvas, clientX, clientY, opaqueCore) {
  const rect = canvas.getBoundingClientRect();
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY) || rect.width <= 0 || rect.height <= 0 ||
      clientX < rect.left || clientY < rect.top || clientX >= rect.right || clientY >= rect.bottom) return false;
  const localX = clientX - rect.left, localY = clientY - rect.top;
  if (opaqueCore && localX >= opaqueCore.left && localX <= opaqueCore.right &&
      localY >= opaqueCore.top && localY <= opaqueCore.bottom) return true;
  const x = Math.floor(localX * canvas.width / rect.width);
  const y = Math.floor(localY * canvas.height / rect.height);
  return canvas.getContext('2d').getImageData(x, y, 1, 1).data[3] >= 32;
}
