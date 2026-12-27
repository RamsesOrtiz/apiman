import { Check, CheckCircle2, Copy, FilePlus2, Globe, ShieldCheck, Terminal } from 'lucide-react';
import type { EnvironmentSummary } from '../types';
import { PrivateNetworkControl } from './ui';

/** Secondary request actions under the URL bar: environment, cURL, New/Save, and private network. */
export function RequestToolbar({
  environments,
  onSelectEnvironment,
  onManageEnvironments,
  onImportCurl,
  onCopyCurl,
  canCopyCurl,
  curlCopied,
  onNewRequest,
  onSave,
  canSave,
  saveBusy,
  saveTitle,
  isUpdate,
  onOpenAssertions,
  hasUnsavedChanges,
  allowPrivateNetwork,
  onAllowPrivateNetworkChange,
}: {
  environments: EnvironmentSummary[];
  onSelectEnvironment: (envId: string) => void;
  onManageEnvironments: () => void;
  onImportCurl: () => void;
  onCopyCurl: () => void;
  canCopyCurl: boolean;
  curlCopied: boolean;
  onNewRequest: () => void;
  onSave: () => void;
  canSave: boolean;
  saveBusy: boolean;
  saveTitle: string;
  isUpdate: boolean;
  onOpenAssertions?: () => void;
  hasUnsavedChanges: boolean;
  allowPrivateNetwork: boolean;
  onAllowPrivateNetworkChange: (allowed: boolean) => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-0.5">
      <span className="hidden items-center gap-1.5 text-xs text-slate-300 sm:inline-flex">
        <ShieldCheck size={16} className="text-emerald-300" aria-hidden="true" />
        Sent through your local proxy
      </span>
      <div className="flex flex-1 flex-wrap items-center justify-between gap-2 sm:flex-none sm:justify-end">
        <div className="flex items-center gap-1">
          <label className="sr-only" htmlFor="active-env-select">Active environment</label>
          <Globe size={14} className="hidden text-slate-400 sm:inline" aria-hidden="true" />
          <select
            id="active-env-select"
            value={environments.find((env) => env.isActive === 1)?.id ?? ''}
            onChange={(event) => onSelectEnvironment(event.target.value)}
            className="form-input !h-9 w-auto max-w-[140px] !py-0 text-xs"
          >
            <option value="" className="bg-slate-900 text-slate-200">No env</option>
            {environments.map((env) => (
              <option key={env.id} value={env.id} className="bg-slate-900 text-slate-200">{env.name}</option>
            ))}
          </select>
          <button type="button" className="secondary-button !px-2 text-xs" onClick={onManageEnvironments} aria-label="Manage environments">
            Env
          </button>
        </div>
        <button type="button" className="secondary-button" onClick={onImportCurl} title="Import cURL command">
          <Terminal size={15} aria-hidden="true" /> <span className="hidden sm:inline">Import cURL</span>
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={!canCopyCurl}
          onClick={onCopyCurl}
          title={canCopyCurl ? 'Copy request as cURL (secrets redacted)' : 'Enter a request URL to copy as cURL'}
        >
          {curlCopied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          <span className="hidden sm:inline">{curlCopied ? 'Copied' : 'cURL'}</span>
        </button>
        <button type="button" className="secondary-button" onClick={onNewRequest}>
          <FilePlus2 size={16} aria-hidden="true" /> <span>New<span className="sr-only sm:not-sr-only"> request</span></span>
        </button>
        {isUpdate && onOpenAssertions && (
          <button
            type="button"
            className="secondary-button"
            onClick={onOpenAssertions}
            title="Configure declarative assertions for this saved request"
          >
            <CheckCircle2 size={15} aria-hidden="true" className="text-emerald-300" />
            <span className="hidden sm:inline">Assertions</span>
          </button>
        )}
        <button type="button" className="secondary-button" disabled={!canSave} onClick={onSave} aria-keyshortcuts="Control+S Meta+S" title={saveTitle}>
          {saveBusy ? <span className="spinner !h-3.5 !w-3.5" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />} <span>{isUpdate ? 'Update' : 'Save'}</span>
          {hasUnsavedChanges && <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-amber-300" aria-label="Unsaved changes" />}
        </button>
        <PrivateNetworkControl allowed={allowPrivateNetwork} onChange={onAllowPrivateNetworkChange} />
      </div>
    </div>
  );
}
