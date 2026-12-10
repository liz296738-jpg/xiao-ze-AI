import { installMath } from "./math.js";
const byId = id => document.getElementById(id);
const storageKey = () => signedIn ? 'xiaoze.admin.history.v1' : 'xiaoze.guest.history.v1';
let remaining = null;
let demoMode = true;
function updateMode() { byId('mode').textContent = (demoMode ? '小泽 AI · 演示模式' : '小泽 AI') + (signedIn ? ' · 管理员' : ' · 访客剩余 ' + (remaining ?? '…') + ' 次'); }
const defaultNotice = 'AI 生成的回答可能有误，请核实重要信息。';
let signedIn = false;
let conversations = [];
let activeId = null;
let image = null;
let pending = null;
let attachmentLoading = false;
let attachmentVersion = 0;
const md = typeof window.markdownit === 'function' ? window.markdownit({html:false,breaks:true,linkify:false}).disable('image') : null;
if (md) {
  md.validateLink = url => /^(https?:\/\/|mailto:)/i.test(url);
  if (window.katex) installMath(md, window.katex);
}

async function request(path, data) {
  const options = data === undefined ? {} : {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(data)
  };
  const response = await fetch(path, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || '请求失败，请重试。');
  return payload;
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function notice(message = defaultNotice) {
  byId('notice').textContent = message;
}

function current() {
  return conversations.find(chat => chat.id === activeId);
}

function save() {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(conversations));
  } catch {
    return false;
  }
  return true;
}

function sidebar(open) {
  byId('sidebar').classList.toggle('open', open);
  byId('menu').setAttribute('aria-expanded', String(open));
}

function render() {
  const chat = current();
  const list = byId('history');
  const messages = byId('messages');
  list.replaceChildren();
  messages.replaceChildren();
  byId('account-text').textContent = signedIn ? 'admin · 退出登录' : '登录账户';
  byId('conversation-title').textContent = chat?.title || '新对话';
  byId('welcome').hidden = Boolean(chat?.messages.length);
  byId('send').disabled = Boolean(pending || attachmentLoading);
  if (!conversations.length) list.append(element('p', '还没有聊天记录', 'empty'));

  for (const item of conversations) {
    const row = element('div', '', 'history-row' + (item.id === activeId ? ' active' : ''));
    const open = element('button', item.title, 'history-open');
    open.title = item.title;
    open.onclick = () => {
      activeId = item.id;
      sidebar(false);
      render();
    };
    const remove = element('button', '×', 'history-del');
    remove.setAttribute('aria-label', '删除会话：' + item.title);
    remove.onclick = () => {
      if (!confirm('删除这段聊天记录？')) return;
      conversations = conversations.filter(entry => entry.id !== item.id);
      if (activeId === item.id) activeId = null;
      notice(save() ? defaultNotice : '浏览器无法保存删除操作。');
      render();
    };
    const rename = element('button', '⋯', 'history-del');
    rename.setAttribute('aria-label','重命名会话');
    rename.onclick = () => { const name = window.prompt('修改对话标题', item.title)?.trim(); if (name) { item.title = name.slice(0,60); save(); render(); } };
    row.append(open, rename, remove);
    list.append(row);
  }

  for (const entry of chat?.messages || []) {
    const message = element('article', '', 'message ' + entry.role);
    message.append(element('b', entry.role === 'user' ? '你' : '小泽'));
    if (entry.image) {
      const preview = element('img');
      preview.src = entry.image.src;
      preview.alt = entry.image.name;
      message.append(preview);
    }
    if (entry.document) message.append(element('div', '▤  ' + entry.document.name + (entry.document.truncated ? ' · 部分内容' : ''), 'document-chip'));
    if (entry.content) {
      if (entry.role === 'assistant' && md) {
        const content = element('div', '', 'markdown');
        content.innerHTML = md.render(entry.content);
        for (const link of content.querySelectorAll('a')) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
        for (const table of content.querySelectorAll('table')) { const wrap = element('div','','table-wrap'); table.before(wrap); wrap.append(table); }
        message.append(content);
      } else message.append(element('p', entry.content));
    }
    if(entry.role === 'assistant') { const copy = element('button','复制回答','copy'); copy.onclick=async()=>{try{await navigator.clipboard.writeText(entry.content);copy.textContent='已复制';}catch{notice('无法复制，请手动选择文字。');}}; message.append(copy); }
    messages.append(message);
  }
  if (chat && pending?.id === chat.id) messages.append(element('p', '小泽正在回复…'));
  byId('scroll').scrollTop = byId('scroll').scrollHeight;
}

function applySession(session) {
  signedIn = session.signedIn;
  demoMode = session.demo; remaining = session.remaining; updateMode();
  conversations = [];
  {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey()) || '[]');
      if (Array.isArray(stored)) conversations = stored;
    } catch {
      notice('浏览器里的聊天记录无法读取。');
    }
  }
  activeId = null;
  render();
}

function showLogin() {
  byId('login-error').textContent = '';
  byId('login').showModal();
}

function setImage(attachment) {
  attachmentVersion++;
  image = attachment;
  const container = byId('attachment');
  container.replaceChildren();
  container.hidden = !attachment;
  byId('file').value = '';
  if (!attachment) return;
  const preview = element(attachment.kind === 'document' ? 'span' : 'img');
  if (attachment.kind === 'document') { preview.className = 'file-icon'; preview.textContent = '▤'; }
  else { preview.src = attachment.src; preview.alt = '附件预览'; }
  const clear = element('button', '×');
  clear.type = 'button';
  clear.setAttribute('aria-label', '移除附件');
  clear.onclick = () => setImage(null);
  container.append(preview, element('span', attachment.name + (attachment.truncated ? ' · 部分内容' : '')), clear);
}

const DOCUMENT_LIMIT = 18000;
let mammothLoader;
function loadMammoth() {
  if (window.mammoth) return Promise.resolve(window.mammoth);
  if (!mammothLoader) mammothLoader = new Promise((resolve,reject)=>{
    const script = document.createElement('script');
    script.src='/vendor/mammoth.js';
    script.onload=()=>window.mammoth ? resolve(window.mammoth) : reject(new Error('Word 解析组件加载失败'));
    script.onerror=()=>{script.remove();reject(new Error('Word 解析组件加载失败'));};
    document.head.append(script);
  }).catch(err=>{mammothLoader=null;throw err;});
  return mammothLoader;
}
async function extractDocument(file, extension) {
  let text='', truncated=false;
  if (extension === 'pdf') {
    const pdfjs = await import('/vendor/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.mjs';
    const task = pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,cMapUrl:'/vendor/cmaps/',cMapPacked:true});
    try {
      const pdf=await task.promise;
      const pages=Math.min(pdf.numPages,50);
      truncated=pdf.numPages>pages;
      for(let n=1;n<=pages;n++){
        const page=await pdf.getPage(n);
        const content=await page.getTextContent();
        text+='\n[第 '+n+' 页]\n'+content.items.map(item=>typeof item.str==='string'?item.str+(item.hasEOL?'\n':' '):'').join('');
        page.cleanup();
        if(text.length>DOCUMENT_LIMIT){truncated=true;break;}
      }
      if(!text.replace(/\[第 \d+ 页\]/g,'').trim()) throw new Error('PDF 没有可提取的文字，扫描件请转换成图片上传。');
    } finally { await task.destroy(); }
  } else if(extension==='docx') {
    const mammoth=await loadMammoth();
    text=(await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()})).value;
  } else {
    text=await file.text();
    if(text.includes('\u0000')) throw new Error('无法读取此文件，请转换成 UTF-8 文本。');
  }
  if(!text.trim()) throw new Error('文件没有可读取的文字。');
  return {kind:'document',name:file.name.slice(0,250),text:text.slice(0,DOCUMENT_LIMIT),truncated:truncated||text.length>DOCUMENT_LIMIT};
}
byId('file').onchange = async () => {
  const file = byId('file').files[0];
  if (!file) return;
  const extension=file.name.split('.').pop().toLowerCase();
  const isImage=['image/png','image/jpeg','image/webp','image/gif'].includes(file.type);
  const isDocument=['pdf','docx','txt','md','csv','json','log','xml','html','py','js','java','c','cpp'].includes(extension);
  if ((!isImage&&!isDocument) || file.size > 10 * 1024 * 1024) {
    notice('请选择 10 MB 以内的图片、PDF、DOCX 或文本文件。');
    byId('file').value='';
    return;
  }
  const version=++attachmentVersion;
  attachmentLoading=true; byId('attach').disabled=true; byId('send').disabled=true;
  notice('正在读取附件…');
  try {
    let result;
    if(isImage){
      const bitmap=await createImageBitmap(file);
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,960/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const context=canvas.getContext('2d');
      context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
      result={name:file.name,src:canvas.toDataURL('image/jpeg',.78)};
    } else result=await extractDocument(file,extension);
    if(version!==attachmentVersion)return;
    setImage(result);
    notice(result.truncated?'文件较长，仅提取前 50 页或 18,000 字符。':'附件已就绪，可以针对内容提问。');
  } catch(error) {
    if(version===attachmentVersion) notice(error.message||'附件无法读取，请选择其他文件。');
  } finally {
    attachmentLoading=false;byId('attach').disabled=false;byId('send').disabled=Boolean(pending);byId('file').value='';
  }
};

byId('composer').onsubmit = async event => {
  event.preventDefault();
  const input = byId('prompt');
  const content = input.value.trim();
  if ((!content && !image) || pending || attachmentLoading) return;
  if (!signedIn && remaining === 0) { showLogin(); byId('login-error').textContent = '20 次免费试用已用完，请登录管理员账户。'; return; }
  let chat = current();
  if (!chat) {
    const title = content || image.name;
    chat = {id: crypto.randomUUID(), title: title.slice(0, 28), messages: []};
    conversations.unshift(chat);
    activeId = chat.id;
  }
  const entry = { role:'user', content: content || (image?.kind === 'document' ? '请阅读并总结这份文件。' : ''), image: image?.kind === 'document' ? null : image, document: image?.kind === 'document' ? image : null };
  chat.messages.push(entry);
  pending = chat;
  input.value = '';
  setImage(null);
  notice();
  render();
  try {
    const messages = chat.messages.slice(-24).map(m => ({
      role: m.role, content: (m.content || '已附加图片').slice(0, 8000), ...(m.image ? {image:m.image.src} : {}), ...(m.document ? {document:{name:m.document.name,text:m.document.text}} : {})
    }));
    while (messages.length > 1 && JSON.stringify(messages).length > 8_000_000) messages.shift();
    const answer = await request('/api/chat', {messages});
    chat.messages.push({role:'assistant', content:answer.reply});
    remaining = answer.remaining; updateMode();
    if (conversations.includes(chat) && !save()) notice('浏览器存储空间不足，本次对话暂时只显示在当前页面。');
  } catch (error) {
    chat.messages.pop();
    if (activeId === chat.id && !input.value && !image) {
      input.value = entry.content;
      setImage(entry.document || entry.image);
    }
    if (!chat.messages.length) {
      conversations = conversations.filter(item => item !== chat);
      if (activeId === chat.id) activeId = null;
    }
    notice(error.message);
    if (!signedIn) { try { const status = await request('/api/session'); remaining = status.remaining; updateMode(); } catch {} if (remaining === 0 && !byId('login').open) { showLogin(); byId('login-error').textContent = '20 次免费试用已用完，请登录管理员账户。'; } }
  } finally {
    if (pending === chat) pending = null;
    render();
  }
};

byId('login-form').onsubmit = async event => {
  event.preventDefault();
  if (pending) return;
  const form = event.currentTarget;
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  try {
    applySession(await request('/api/login', Object.fromEntries(new FormData(form))));
    byId('login').close();
    form.reset();
    byId('prompt').focus();
  } catch (error) {
    byId('login-error').textContent = error.message;
  } finally {
    submit.disabled = false;
  }
};

byId('account').onclick = async () => {
  sidebar(false);
  if (!signedIn) return showLogin();
  try {
    if (pending) return notice('请等当前回答结束后再退出。');
    const session = await request('/api/logout', {});
    byId('prompt').value = '';
    setImage(null);
    applySession(session);
    notice('已退出登录。');
  } catch (error) {
    notice(error.message);
  }
};

byId('close').onclick = () => byId('login').close();
byId('attach').onclick = () => byId('file').click();
byId('menu').onclick = () => sidebar(!byId('sidebar').classList.contains('open'));
byId('new').onclick = () => {
  activeId = null;
  byId('prompt').value = '';
  setImage(null);
  sidebar(false);
  notice();
  render();
  byId('prompt').focus();
};
byId('prompt').onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    byId('composer').requestSubmit();
  }
};
for (const button of document.querySelectorAll('[data-prompt]')) {
  button.onclick = () => {
    byId('prompt').value = button.dataset.prompt;
    byId('prompt').focus();
  };
}
notice();
render();
try {
  applySession(await request('/api/session'));
} catch {
  notice('暂时无法连接服务，请刷新后重试。');
}

try{document.documentElement.classList.toggle('dark',localStorage.getItem('xz.theme')==='dark'||(!localStorage.getItem('xz.theme')&&matchMedia('(prefers-color-scheme: dark)').matches));}catch{}
byId('theme').onclick=()=>{const dark=document.documentElement.classList.toggle('dark');try{localStorage.setItem('xz.theme',dark?'dark':'light');}catch{}};
