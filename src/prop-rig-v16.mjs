// Cut the original staff and gripping hand from the first atlas cell. Source PNG stays intact.
const STAFF_CONTOURS = [
  [[174,331],[179,319],[190,309],[205,302],[220,299],[236,300],[252,306],[263,316],[270,330],[272,345],[269,359],[260,370],[248,375],[242,381],[235,381],[230,378],[224,383],[217,382],[211,379],[204,383],[198,379],[194,375],[184,370],[177,361],[173,348]],
  [[197,382],[213,381],[218,390],[227,392],[233,387],[241,387],[247,393],[248,406],[240,416],[233,418],[234,439],[253,444],[260,464],[245,470],[235,464],[235,548],[240,555],[247,568],[246,579],[240,586],[232,587],[225,582],[217,587],[207,586],[199,579],[197,570],[201,558],[207,551],[207,417],[198,414],[190,406],[190,395],[194,389]]
];
const STAFF_PIVOT = [220,401];
export function staffAngleAt(elapsed) {
  return Math.sin(Math.max(0, Number.isFinite(elapsed) ? elapsed : 0) * Math.PI * 2 / 3.8) * .012;
}
export function makeStaffRig(sheets) {
  const base = sheets.get('base'), cell = base.cells[0];
  const headOffset = (cell.anchorX - cell.width / 2) * base.scale;
  const sheet = sheets.get('skullStaff'), staff = sheet.cells[0];
  const points = STAFF_CONTOURS.flat();
  const x = Math.min(...points.map(p => p[0])), y = Math.min(...points.map(p => p[1]));
  const right = Math.max(...points.map(p => p[0])), bottom = Math.max(...points.map(p => p[1]));
  const image = document.createElement('canvas'); image.width = right - x + 1; image.height = bottom - y + 1;
  const ctx = image.getContext('2d'); ctx.save(); ctx.beginPath();
  for (const contour of STAFF_CONTOURS) {
    contour.forEach(([px, py], i) => i === 0 ? ctx.moveTo(px - x, py - y) : ctx.lineTo(px - x, py - y));
    ctx.closePath();
  }
  ctx.clip(); ctx.drawImage(sheet.image, x, y, image.width, image.height, 0, 0, image.width, image.height); ctx.restore();
  return { image, scale: sheet.scale, x: headOffset + (STAFF_PIVOT[0] - staff.x - staff.anchorX) * sheet.scale,
    y: (STAFF_PIVOT[1] - staff.y - staff.height) * sheet.scale, pivotX: STAFF_PIVOT[0] - x, pivotY: STAFF_PIVOT[1] - y };
}
export function drawStaff(ctx, staff, elapsed) {
  const { image, scale, x, y, pivotX, pivotY } = staff;
  ctx.save(); ctx.translate(x, y); ctx.rotate(staffAngleAt(elapsed));
  ctx.drawImage(image, -pivotX * scale, -pivotY * scale, image.width * scale, image.height * scale);
  ctx.restore();
}
