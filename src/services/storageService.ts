import { getDownloadURL, ref, uploadBytes, uploadString } from 'firebase/storage';
import { storage } from '../firebase';
import type { CloudStorageAsset } from '../types';

function sanitizeFileName(name: string): string {
  return (
    name
      .trim()
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || `asset-${Date.now()}`
  );
}

export async function uploadProjectAssetFile(params: {
  uid: string;
  projectId: string;
  file: File;
}): Promise<CloudStorageAsset> {
  const { uid, projectId, file } = params;
  const cleanName = sanitizeFileName(file.name);
  const storagePath = `projects/${uid}/${projectId}/assets/${Date.now()}-${cleanName}`;
  const storageRef = ref(storage, storagePath);

  await uploadBytes(storageRef, file, {
    contentType: file.type || 'application/octet-stream',
  });
  const downloadUrl = await getDownloadURL(storageRef);

  return {
    id: `asset_${Date.now().toString(36)}`,
    name: file.name,
    storagePath,
    downloadUrl,
    contentType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
    uploadedAt: new Date().toISOString(),
  };
}

export async function uploadProjectDataUrlAsset(params: {
  uid: string;
  projectId: string;
  name: string;
  dataUrl: string;
}): Promise<CloudStorageAsset> {
  const { uid, projectId, name, dataUrl } = params;
  const cleanName = sanitizeFileName(name);
  const storagePath = `projects/${uid}/${projectId}/assets/${Date.now()}-${cleanName}`;
  const storageRef = ref(storage, storagePath);

  const mimeMatch = dataUrl.match(/^data:([^;]+);base64,/i);
  const contentType = mimeMatch?.[1] || 'image/png';

  await uploadString(storageRef, dataUrl, 'data_url');
  const downloadUrl = await getDownloadURL(storageRef);

  return {
    id: `asset_${Date.now().toString(36)}`,
    name,
    storagePath,
    downloadUrl,
    contentType,
    sizeBytes: Math.round((dataUrl.length * 3) / 4),
    uploadedAt: new Date().toISOString(),
  };
}
