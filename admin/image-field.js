import {showImage,imageTypes} from '../lecture-images.js?v=img1';

export function imageField(db, picture, changed, {bucket='lecture-images', caption='설명 이미지'}={}) {
  const box = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = caption;
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = Object.keys(imageTypes).join(',');
  file.setAttribute('aria-label',caption+' 선택 (PNG, JPG, WebP · 최대 5MB)');
  const hint = document.createElement('small');
  hint.textContent = 'PNG, JPG, WebP · 최대 5MB';
  const preview = document.createElement('div');
  const label = document.createElement('label');
  label.textContent = '이미지 대체 텍스트';
  const alt = document.createElement('input');
  alt.value = picture?.alt || '';
  label.append(alt);
  alt.oninput=changed;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '첨부 해제';
  box.className = 'lecture-image-field';
  box.append(legend,file,hint,preview,label,remove);
  function active(value) { label.hidden = remove.hidden = !value; }
  active(!!picture);
  showImage(db,preview,picture,bucket,caption);
  let localUrl, pendingFile, selection = 0;
  file.onchange = async () => {
    const current = ++selection;
    const selected = file.files[0];
    if (!selected) return;
    const valid = imageTypes[selected.type] && selected.size <= 5242880;
    const img = document.createElement('img');
    const url = URL.createObjectURL(selected);
    img.src = url;
    img.alt = '선택한 이미지 미리보기';
    try {
      if (!valid) throw Error('PNG, JPG, WebP 파일을 5MB 이하로 선택하세요.');
      await img.decode();
      if (current !== selection) return;
      if(localUrl) URL.revokeObjectURL(localUrl);
      localUrl = url;
      pendingFile = selected;
      preview.replaceChildren(img);
      active(true);
      hint.textContent = selected.name;
      changed();
    } catch {
      if (current === selection) {
        file.value = '';
        hint.textContent = '열 수 없는 이미지입니다. PNG, JPG, WebP 파일을 5MB 이하로 선택하세요.';
      }
    } finally { if(localUrl !== url) URL.revokeObjectURL(url); }
  };
  remove.onclick = () => {
    selection++;
    if(localUrl) URL.revokeObjectURL(localUrl);
    localUrl = pendingFile = picture = null;
    alt.value = file.value = '';
    preview.replaceChildren();
    hint.textContent = 'PNG, JPG, WebP · 최대 5MB';
    active(false);
    changed();
  };
  box.currentPicture = () => localUrl ? {src:localUrl,alt:alt.value} : picture ? {path:picture.path,alt:alt.value} : null;
  box.previewImage = () => {
    const source = preview.querySelector('img');
    return source?.src ? {src:source.src,alt:alt.value} : null;
  };
  box.dispose = () => {selection++;if(localUrl) URL.revokeObjectURL(localUrl)};
  box.persist = async () => {
    if (file.files[0] && file.files[0] !== pendingFile) throw Error('이미지 미리보기를 확인한 뒤 다시 저장하세요.');
    if (pendingFile) {
      const hash = await crypto.subtle.digest('SHA-256',await pendingFile.arrayBuffer());
      let path = Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')+'.'+imageTypes[pendingFile.type];
      if(bucket==='exam-images'){
        const {data,error}=await db.auth.getSession();
        if(error || !data.session) throw Error('로그인 후 이미지를 저장하세요.');
        path=data.session.user.id+'/'+path;
      }
      const {error} = await db.storage.from(bucket).upload(path,pendingFile,{upsert:false});
      if (error && error.error !== 'Duplicate' && !/already exists/i.test(error.message)) throw error;
      picture = {path};
    }
    return picture ? {path:picture.path,alt:alt.value.trim()} : undefined;
  };
  return box;
}
