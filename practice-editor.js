// Keep the native textarea responsible for editing, selection and input methods.
export function setupEditor(input, gutter, overlay) {
  const keywords = new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' '));
  const builtins = new Set('print input range int str bool float list dict set tuple len sum max min sorted open map enumerate zip'.split(' '));
  const tokens = /#[^\n]*|(?:[rubf]{1,2})?(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|\b(?:0[xX][\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)\b|[\p{L}_][\p{L}\p{N}_]*|\n|[^\S\n]+|./gu;
  let active;
  function cursor() {
    const offset=input.selectionDirection==='backward'?input.selectionStart:input.selectionEnd;
    const line=input.value.slice(0,offset).split('\n').length-1;
    active?.classList.remove('current-line');
    active=overlay.children[line];
    active?.classList.add('current-line');
  }
  function sync() {
    overlay.scrollTop=input.scrollTop; overlay.scrollLeft=input.scrollLeft;
    gutter.scrollTop=input.scrollTop;
  }
  input.addEventListener('scroll',sync);
  input.addEventListener('selectionchange',cursor);
  document.addEventListener('selectionchange',()=>{if(document.activeElement===input)cursor()});
  return function render() {
    const fragment=document.createDocumentFragment();
    let line;
    function nextLine(){line=document.createElement('div');fragment.append(line)}
    nextLine();
    for(const [token] of input.value.matchAll(tokens)){
      let type='';
      if(token.startsWith('#'))type='comment';
      else if(/^(?:[rubf]{0,2})["']/i.test(token))type='string';
      else if(keywords.has(token))type='keyword';
      else if(builtins.has(token))type='builtin';
      else if(/^\d/.test(token))type='number';
      token.split('\n').forEach((part,i)=>{
        if(i)nextLine();
        if(!part)return;
        if(!line.hasChildNodes() && /^\s+$/.test(part))type='indent';
        if(!type){line.append(part);return}
        const span=document.createElement('span');
        span.className='py-'+type;span.textContent=part;line.append(span);
      });
    }
    gutter.textContent=Array.from({length:fragment.childElementCount},(_,i)=>i+1).join('\n');
    overlay.replaceChildren(fragment);cursor();sync();
  };
}

export function setupConsoleDivider(handle, editor, panel) {
  function resize(percent){
    const size=Math.max(35,Math.min(95,Math.round(percent)));
    handle.closest('.work').classList.add('resized');
    handle.closest('.work').style.setProperty('--editor-share',size+'fr');
    handle.closest('.work').style.setProperty('--console-share',(100-size)+'fr');
    handle.setAttribute('aria-valuenow',size);
  }
  const observer=new ResizeObserver(()=>{
    if(editor.offsetHeight+panel.offsetHeight)handle.setAttribute('aria-valuenow',Math.round(100*editor.offsetHeight/(editor.offsetHeight+panel.offsetHeight)));
  });
  observer.observe(editor);observer.observe(panel);
  handle.onpointerdown=event=>{handle.setPointerCapture(event.pointerId);event.preventDefault()};
  handle.onpointermove=event=>{
    if(!handle.hasPointerCapture(event.pointerId))return;
    const top=editor.getBoundingClientRect().top;
    resize(100*(event.clientY-top)/(panel.getBoundingClientRect().bottom-top-handle.offsetHeight));
  };
  handle.onkeydown=event=>{
    const delta={ArrowUp:-5,ArrowDown:5,Home:-100,End:100}[event.key];
    if(delta!==undefined){event.preventDefault();resize(100*editor.offsetHeight/(editor.offsetHeight+panel.offsetHeight)+delta)}
  };
}
