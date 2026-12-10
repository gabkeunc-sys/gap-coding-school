export const imageTypes = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};

export function showImage(db, container, picture) {
  if (!picture?.path) return;
  const img = document.createElement('img');
  img.alt = picture.alt || '강의노트 첨부 이미지';
  img.className = 'lecture-picture';
  img.loading = 'lazy';
  container.append(img);
  db.storage.from('lecture-images').createSignedUrl(picture.path, 86400).then(({data,error}) => {
    if (!error && data) img.src = data.signedUrl;
  });
}
