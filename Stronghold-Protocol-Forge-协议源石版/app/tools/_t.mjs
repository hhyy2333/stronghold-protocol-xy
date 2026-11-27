
import fs from 'node:fs';
// 用 sharp 不可用，改用纯 JS 读 webp？不行。
// 直接看原 PNG
const p = 'public/assets/local/scene/tex/TX_church_tower_D.png';
console.log(fs.existsSync(p) ? 'PNG 存在 ' + fs.statSync(p).size : 'PNG 不存在');
const p2 = 'public/assets/local/scene/tex/TX_LTNYSchool_D.png';
console.log(fs.existsSync(p2) ? 'LTNY PNG 存在 ' + fs.statSync(p2).size : 'LTNY PNG 不存在');
