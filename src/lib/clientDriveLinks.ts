// Safe to import in the browser (the rest of clientDrive.ts talks to Google and is server-only).
export const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${id}`;
