import {File,Paths} from 'expo-file-system';
import {shareAsync} from 'expo-sharing';
import type {ExportFiles} from './export.ts';

const EXPORT_FILE=/^ritmo-export-\d{4}-\d{2}-\d{2}\.json$/;

/** Native side of REQ-CTA-012: the cache directory and the system share sheet (no e-mail, Q168). */
export const expoExportFiles:ExportFiles={
  async clear() {
    for(const entry of Paths.cache.list()) if(entry instanceof File&&EXPORT_FILE.test(entry.name)) entry.delete();
  },
  async write(name,contents) {
    const file=new File(Paths.cache,name);
    file.create({overwrite:true});
    await file.write(contents);
    return file.uri;
  },
  share:uri=>shareAsync(uri,{mimeType:'application/json',UTI:'public.json'}),
};
