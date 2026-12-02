import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  GeneratedProjectPayload,
  ProjectCategory,
  ProjectFile,
  ProjectRecord,
  ProjectVersion,
} from '../types';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

function toDate(value: unknown): Date | null {
  if (value instanceof Timestamp) {
    return value.toDate();
  }
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}

function clampString(val: string, max: number): string {
  return (val ?? '').slice(0, max);
}

function sanitizeFiles(files: ProjectFile[]): ProjectFile[] {
  return files.slice(0, 30).map((file, idx) => ({
    id: file.id && /^[a-zA-Z0-9_-]+$/.test(file.id) ? file.id.slice(0, 120) : makeSafeId(`f${idx}`),
    path: clampString(file.path || `file_${idx}.txt`, 256),
    language: clampString(file.language || 'plaintext', 40),
    content: clampString(file.content ?? '', 390000),
  }));
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const existing = await getDoc(ref);
    const displayName = clampString(user.displayName || user.email?.split('@')[0] || 'Creator', 120);
    const photoURL = user.photoURL ? clampString(user.photoURL, 500) : undefined;

    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        ...(photoURL ? { photoURL } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        ...(photoURL ? { photoURL } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToUserProjects(
  uid: string,
  onUpdate: (projects: ProjectRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, 'projects'),
    where('ownerId', '==', uid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: ProjectRecord[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            ownerId: String(data.ownerId || uid),
            title: String(data.title || 'Untitled Project'),
            category: (data.category as ProjectCategory) || 'website',
            techStack: String(data.techStack || ''),
            summary: String(data.summary || ''),
            entryPreviewFile: String(data.entryPreviewFile || 'index.html'),
            buildAndDeployNotes: String(data.buildAndDeployNotes || ''),
            limitations: String(data.limitations || ''),
            currentVersion: Number(data.currentVersion || 1),
            fileCount: Number(data.fileCount || 0),
            files: [],
            versions: [],
            createdAt: toDate(data.createdAt),
            updatedAt: toDate(data.updatedAt),
          };
        })
        .sort((a, b) => (b.updatedAt?.getTime() || 0) - (a.updatedAt?.getTime() || 0));
      onUpdate(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'projects');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function loadProjectDetails(project: ProjectRecord): Promise<ProjectRecord> {
  if (project.isLocalDraft) {
    return project;
  }
  const filesPath = `projects/${project.id}/files`;
  const versionsPath = `projects/${project.id}/versions`;

  let files: ProjectFile[] = [];
  let versions: ProjectVersion[] = [];

  try {
    const filesSnap = await getDocs(
      query(collection(db, 'projects', project.id, 'files'), where('ownerId', '==', project.ownerId))
    );
    files = filesSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          path: String(data.path),
          language: String(data.language),
          content: String(data.content),
        };
      })
      .sort((a, b) => a.path.localeCompare(b.path));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, filesPath);
  }

  try {
    const versionsSnap = await getDocs(
      query(
        collection(db, 'projects', project.id, 'versions'),
        where('ownerId', '==', project.ownerId)
      )
    );
    versions = versionsSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          projectId: String(data.projectId || project.id),
          ownerId: String(data.ownerId || project.ownerId),
          versionNumber: Number(data.versionNumber || 1),
          label: String(data.label || 'Snapshot'),
          summary: String(data.summary || ''),
          entryPreviewFile: String(data.entryPreviewFile || project.entryPreviewFile),
          files: Array.isArray(data.files)
            ? data.files.map((f: { path?: string; language?: string; content?: string }) => ({
                path: String(f.path || ''),
                language: String(f.language || 'plaintext'),
                content: String(f.content || ''),
              }))
            : [],
          createdAt: toDate(data.createdAt),
        };
      })
      .sort((a, b) => b.versionNumber - a.versionNumber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, versionsPath);
  }

  return {
    ...project,
    files,
    versions,
  };
}

export async function createProjectInFirestore(
  uid: string,
  payload: GeneratedProjectPayload,
  versionLabel = 'Initial build'
): Promise<ProjectRecord> {
  const projectId = makeSafeId('proj');
  const cleanFiles = sanitizeFiles(payload.files);
  const versionId = makeSafeId('ver');

  const batch = writeBatch(db);
  const projectRef = doc(db, 'projects', projectId);

  const projectDoc = {
    id: projectId,
    ownerId: uid,
    title: clampString(payload.title || 'Untitled Project', 160),
    category: payload.category,
    techStack: clampString(payload.techStack || '', 200),
    summary: clampString(payload.summary || '', 2000),
    entryPreviewFile: clampString(payload.entryPreviewFile || cleanFiles[0]?.path || 'index.html', 200),
    buildAndDeployNotes: clampString(payload.buildAndDeployNotes || '', 8000),
    limitations: clampString(payload.limitations || '', 4000),
    currentVersion: 1,
    fileCount: cleanFiles.length,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(projectRef, projectDoc);

  for (const file of cleanFiles) {
    const fileId = file.id || makeSafeId('file');
    const fileRef = doc(db, 'projects', projectId, 'files', fileId);
    batch.set(fileRef, {
      id: fileId,
      projectId,
      ownerId: uid,
      path: file.path,
      language: file.language,
      content: file.content,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Keep version snapshot under Firestore 1MB limit
  const snapshotFiles = cleanFiles.slice(0, 25).map((f) => ({
    path: f.path,
    language: f.language,
    content: clampString(f.content, 30000),
  }));

  const versionRef = doc(db, 'projects', projectId, 'versions', versionId);
  batch.set(versionRef, {
    id: versionId,
    projectId,
    ownerId: uid,
    versionNumber: 1,
    label: clampString(versionLabel, 200),
    summary: clampString(payload.summary || '', 2000),
    entryPreviewFile: projectDoc.entryPreviewFile,
    files: snapshotFiles,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `projects/${projectId}`);
  }

  return {
    id: projectId,
    ownerId: uid,
    title: projectDoc.title,
    category: projectDoc.category,
    techStack: projectDoc.techStack,
    summary: projectDoc.summary,
    entryPreviewFile: projectDoc.entryPreviewFile,
    buildAndDeployNotes: projectDoc.buildAndDeployNotes,
    limitations: projectDoc.limitations,
    currentVersion: 1,
    fileCount: cleanFiles.length,
    files: cleanFiles,
    versions: [
      {
        id: versionId,
        projectId,
        ownerId: uid,
        versionNumber: 1,
        label: versionLabel,
        summary: projectDoc.summary,
        entryPreviewFile: projectDoc.entryPreviewFile,
        files: snapshotFiles,
        createdAt: new Date(),
      },
    ],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

export async function saveProjectUpdateInFirestore(
  uid: string,
  project: ProjectRecord,
  updatedFiles: ProjectFile[],
  options: {
    title?: string;
    summary?: string;
    techStack?: string;
    entryPreviewFile?: string;
    buildAndDeployNotes?: string;
    limitations?: string;
    createNewVersion?: boolean;
    versionLabel?: string;
  } = {}
): Promise<ProjectRecord> {
  const cleanFiles = sanitizeFiles(updatedFiles);
  const nextVersionNum = options.createNewVersion
    ? project.currentVersion + 1
    : project.currentVersion;

  const batch = writeBatch(db);
  const projectRef = doc(db, 'projects', project.id);

  const existingFilesSnap = await getDocs(
    query(collection(db, 'projects', project.id, 'files'), where('ownerId', '==', uid))
  ).catch((err) => handleFirestoreError(err, OperationType.LIST, `projects/${project.id}/files`));

  const nextTitle = clampString(options.title ?? project.title, 160);
  const nextSummary = clampString(options.summary ?? project.summary, 2000);
  const nextTechStack = clampString(options.techStack ?? project.techStack, 200);
  const nextEntry = clampString(options.entryPreviewFile ?? project.entryPreviewFile, 200);
  const nextNotes = clampString(options.buildAndDeployNotes ?? project.buildAndDeployNotes, 8000);
  const nextLimits = clampString(options.limitations ?? project.limitations, 4000);

  batch.update(projectRef, {
    title: nextTitle,
    category: project.category,
    techStack: nextTechStack,
    summary: nextSummary,
    entryPreviewFile: nextEntry,
    buildAndDeployNotes: nextNotes,
    limitations: nextLimits,
    currentVersion: nextVersionNum,
    fileCount: cleanFiles.length,
    updatedAt: serverTimestamp(),
  });

  const existingById = new Map(existingFilesSnap.docs.map((d) => [d.id, d]));
  const keptIds = new Set<string>();

  for (const file of cleanFiles) {
    const fileId = file.id || makeSafeId('file');
    keptIds.add(fileId);
    const fileRef = doc(db, 'projects', project.id, 'files', fileId);
    if (existingById.has(fileId)) {
      batch.update(fileRef, {
        path: file.path,
        language: file.language,
        content: file.content,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(fileRef, {
        id: fileId,
        projectId: project.id,
        ownerId: uid,
        path: file.path,
        language: file.language,
        content: file.content,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  for (const [oldId] of existingById.entries()) {
    if (!keptIds.has(oldId)) {
      batch.delete(doc(db, 'projects', project.id, 'files', oldId));
    }
  }

  let newVersion: ProjectVersion | null = null;
  if (options.createNewVersion) {
    const versionId = makeSafeId('ver');
    const snapshotFiles = cleanFiles.slice(0, 25).map((f) => ({
      path: f.path,
      language: f.language,
      content: clampString(f.content, 30000),
    }));
    const label = clampString(options.versionLabel || `Revision v${nextVersionNum}`, 200);
    batch.set(doc(db, 'projects', project.id, 'versions', versionId), {
      id: versionId,
      projectId: project.id,
      ownerId: uid,
      versionNumber: nextVersionNum,
      label,
      summary: nextSummary,
      entryPreviewFile: nextEntry,
      files: snapshotFiles,
      createdAt: serverTimestamp(),
    });
    newVersion = {
      id: versionId,
      projectId: project.id,
      ownerId: uid,
      versionNumber: nextVersionNum,
      label,
      summary: nextSummary,
      entryPreviewFile: nextEntry,
      files: snapshotFiles,
      createdAt: new Date(),
    };
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${project.id}`);
  }

  return {
    ...project,
    title: nextTitle,
    summary: nextSummary,
    techStack: nextTechStack,
    entryPreviewFile: nextEntry,
    buildAndDeployNotes: nextNotes,
    limitations: nextLimits,
    currentVersion: nextVersionNum,
    fileCount: cleanFiles.length,
    files: cleanFiles,
    versions: newVersion ? [newVersion, ...project.versions] : project.versions,
    updatedAt: new Date(),
  };
}

export async function renameProjectInFirestore(projectId: string, newTitle: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'projects', projectId), {
      title: clampString(newTitle.trim() || 'Untitled Project', 160),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
  }
}

export async function duplicateProjectInFirestore(
  uid: string,
  source: ProjectRecord
): Promise<ProjectRecord> {
  const full = source.files.length > 0 ? source : await loadProjectDetails(source);
  return createProjectInFirestore(
    uid,
    {
      title: `${full.title} (Copy)`.slice(0, 160),
      category: full.category,
      techStack: full.techStack,
      summary: full.summary,
      entryPreviewFile: full.entryPreviewFile,
      files: full.files.map((f) => ({ path: f.path, language: f.language, content: f.content })),
      buildAndDeployNotes: full.buildAndDeployNotes,
      limitations: full.limitations,
    },
    `Duplicated from ${full.title}`
  );
}

export async function deleteProjectInFirestore(uid: string, projectId: string): Promise<void> {
  try {
    const subcollections = ['files', 'versions', 'products', 'orders', 'customers', 'coupons', 'reviews'];
    const snaps = await Promise.all(
      subcollections.map((sub) =>
        getDocs(query(collection(db, 'projects', projectId, sub), where('ownerId', '==', uid)))
      )
    );

    const allRefs = snaps.flatMap((s) => s.docs.map((d) => d.ref));
    for (let i = 0; i < allRefs.length; i += 450) {
      const batch = writeBatch(db);
      for (const ref of allRefs.slice(i, i + 450)) {
        batch.delete(ref);
      }
      if (i + 450 >= allRefs.length) {
        batch.delete(doc(db, 'projects', projectId));
      }
      await batch.commit();
    }
    if (allRefs.length === 0) {
      await deleteDoc(doc(db, 'projects', projectId));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}`);
  }
}

