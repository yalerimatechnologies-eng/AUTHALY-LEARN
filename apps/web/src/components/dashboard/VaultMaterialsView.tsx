import React, { useRef, useState } from 'react';
import {
  HardDrive,
  RefreshCw,
  UploadCloud,
  CheckCircle2,
  FileAudio,
  FileText,
  Trash2,
} from 'lucide-react';
import { VaultItemSkeleton } from './SkeletonLoader';
import { EmptyState } from './EmptyState';
import {
  uploadLearningMaterial,
  deleteLearningMaterial,
  formatBytes,
  type LearningMaterial,
} from '../../services/materialService';

const MAX_UPLOAD_BYTES = 1.5 * 1024 * 1024; // stored as base64 inside one JSON row + localStorage

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

interface VaultMaterialsViewProps {
  materials: LearningMaterial[];
  isLoading: boolean;
  onRefresh: () => void;
  onMaterialsUpdated: (materials: LearningMaterial[]) => void;
}

export const VaultMaterialsView: React.FC<VaultMaterialsViewProps> = ({
  materials,
  isLoading,
  onRefresh,
  onMaterialsUpdated,
}) => {
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadTitle, setUploadTitle] = useState<string>('');
  const [uploadCategory, setUploadCategory] = useState<'voice_note' | 'document'>('voice_note');
  const [uploadSuccessNotice, setUploadSuccessNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setUploadSuccessNotice(null);
    setUploadError(null);

    try {
      if (file.size > MAX_UPLOAD_BYTES) {
        throw new Error('File is too large (max 1.5 MB until Supabase Storage is wired in).');
      }
      const dataUrl = await readAsDataUrl(file);
      const updated = await uploadLearningMaterial({
        title: uploadTitle.trim() || file.name,
        category: uploadCategory,
        sizeBytes: file.size,
        mimeType: file.type || 'application/octet-stream',
        dataUrl,
      });
      onMaterialsUpdated(updated);
      setUploadTitle('');
      setUploadSuccessNotice(`"${updated[0]?.title ?? file.name}" published to the vault.`);
      setTimeout(() => setUploadSuccessNotice(null), 4000);
    } catch (err) {
      console.error(err);
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeleteMaterial = async (id: string) => {
    await deleteLearningMaterial(id);
    onMaterialsUpdated(materials.filter((m) => m.id !== id));
  };

  return (
    <section className="rounded-3xl bg-white p-6 sm:p-7 border border-silver-200 shadow-sm space-y-6">
      <div className="flex items-center justify-between pb-4 border-b border-silver-200">
        <div className="flex items-center gap-2">
          <HardDrive className="h-4 w-4 text-electric-blue" />
          <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal-950">
            Distribution Vault
          </h3>
        </div>
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-1 text-xs text-charcoal-600 hover:text-electric-blue transition font-medium"
        >
          <RefreshCw className="h-3 w-3" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Upload Input Bar */}
      <div className="rounded-2xl bg-silver-50 p-4 border border-silver-200 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="text"
            value={uploadTitle}
            onChange={(e) => setUploadTitle(e.target.value)}
            placeholder="Material Title"
            className="sm:col-span-2 rounded-xl bg-white px-3.5 py-2 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
          />
          <select
            value={uploadCategory}
            onChange={(e) =>
              setUploadCategory(e.target.value as 'voice_note' | 'document')
            }
            className="rounded-xl bg-white px-3 py-2 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
          >
            <option value="voice_note">Audio Recording</option>
            <option value="document">Course Document</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            onChange={handleFileUpload}
            className="hidden"
            id="vault-file-picker"
          />
          <label
            htmlFor="vault-file-picker"
            className={`w-full flex items-center justify-center gap-2 rounded-xl bg-charcoal-950 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-charcoal-900 cursor-pointer transition ${
              isUploading ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            <UploadCloud className="h-4 w-4 text-electric-cyan" />
            <span>
              {isUploading
                ? 'Broadcasting to Mesh Network...'
                : 'Select File & Broadcast to Students'}
            </span>
          </label>
        </div>

        {uploadError && (
          <div className="text-xs text-red-800 bg-red-50 p-2.5 rounded-xl border border-red-200">
            {uploadError}
          </div>
        )}

        {uploadSuccessNotice && (
          <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 p-2.5 rounded-xl border border-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>{uploadSuccessNotice}</span>
          </div>
        )}
      </div>

      {/* Materials List */}
      <div className="space-y-2.5">
        <h4 className="text-xs font-bold uppercase tracking-wider text-charcoal-600">
          Published Learning Materials ({materials.length})
        </h4>

        {isLoading ? (
          <VaultItemSkeleton />
        ) : materials.length === 0 ? (
          <EmptyState
            title="No materials published yet"
            description="Upload an audio lecture or course handbook above to broadcast directly to connected learners."
          />
        ) : (
          <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
            {materials.map((mat) => (
              <div
                key={mat.id}
                className="group flex items-center justify-between rounded-2xl bg-silver-50 p-3.5 border border-silver-200 hover:border-electric-blue/40 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center justify-center rounded-xl bg-white p-2.5 text-charcoal-900 border border-silver-200 group-hover:border-electric-blue transition">
                    {mat.category === 'voice_note' ? (
                      <FileAudio className="h-4 w-4 text-electric-blue" />
                    ) : (
                      <FileText className="h-4 w-4 text-electric-cyan" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-charcoal-950 truncate">{mat.title}</p>
                    <p className="text-[11px] text-charcoal-500 font-mono">
                      {formatBytes(mat.sizeBytes)} • {mat.mimeType}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleDeleteMaterial(mat.id)}
                    className="p-1.5 text-charcoal-400 hover:text-red-600 transition"
                    title="Delete material"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
