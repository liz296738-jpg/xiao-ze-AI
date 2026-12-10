import test from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import katex from 'katex';
import {installMath} from '../public/math.js';
const parser=new MarkdownIt({html:false,breaks:true});
installMath(parser,katex);
const render=s=>parser.render(s);
test('inline variables and TeX delimiters render',()=>{
  const html=render(String.raw`材料的畸变能密度 $v_d$，主应力 \(\sigma_1\)。`);
  assert.equal((html.match(/class="math-inline"/g)||[]).length,2);
  assert.match(html,/class="katex"/);
  assert.doesNotMatch(html,/class="math-error"/);
});
test('von Mises equation on its own lines renders fractions and square roots',()=>{
  const html=render('相当应力：\n\n$$\n'+String.raw`\sigma_{r4} = \sqrt{\frac{1}{2}\left[(\sigma_1-\sigma_2)^2 + (\sigma_2-\sigma_3)^2 + (\sigma_3-\sigma_1)^2\right]}`+'\n$$\n\n强度条件：');
  assert.match(html,/class="math-display"/);
  assert.match(html,/class="katex-display"/);
  assert.match(html,/<mfrac>/);
  assert.match(html,/<msqrt>/);
  assert.doesNotMatch(html,/class="math-error"/);
});
test('bracket display and matrix render',()=>{
  const html=render(String.raw`\[\begin{bmatrix}1&2\\3&4\end{bmatrix}\]`);
  assert.match(html,/class="katex-display"/);
  assert.match(html,/<mtable/);
});
test('code and currency remain literal; bold survives',()=>{
  const html=render('**重点**，价格 $5 和 $10。\n\n~~~tex\n$y=x^2$\n~~~');
  assert.match(html,/<strong>重点<\/strong>/);
  assert.match(html,/\$5 和 \$10/);
  assert.match(html,/\$y=x\^2\$/);
  assert.doesNotMatch(html,/class="math-inline"/);
});
test('invalid math cannot inject HTML',()=>{
  const html=render(String.raw`$\href{javascript:alert(1)}{test}$ <img src=x onerror=alert(1)>`);
  assert.doesNotMatch(html,/<img |href="javascript:/);
});
