import { useEffect, useState, type ReactNode } from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { LIMITS, type Folder } from '@notes/shared';
import { flattenFolders } from '../lib/folders';

export function ModalShell({ title, description, children, onClose }: { title: string; description?: ReactNode; children: ReactNode; onClose: () => void }) {
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="scrim" />
        <Dialog.Content className="dialog">
          <div className="dialog__head">
            <Dialog.Title className="dialog__title">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button className="icon-btn" aria-label="Close">
                <X size={18} aria-hidden />
              </button>
            </Dialog.Close>
          </div>
          {description ? <Dialog.Description className="dialog__text">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** New folder or rename. */
export function FolderDialog({
  folders,
  initial,
  onSubmit,
  onClose,
}: {
  folders: Folder[];
  initial?: { id?: string; name?: string; parentId?: string | null };
  onSubmit: (v: { name: string; parentId: string | null }) => Promise<void>;
  onClose: () => void;
}) {
  const renaming = !!initial?.id;
  const [name, setName] = useState(initial?.name ?? '');
  const [parentId, setParentId] = useState<string | null>(initial?.parentId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const options = flattenFolders(folders).filter((f) => f.id !== initial?.id);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('Give the folder a name');
    setBusy(true);
    try {
      await onSubmit({ name: name.trim(), parentId });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <ModalShell title={renaming ? 'Rename folder' : 'New folder'} onClose={onClose}>
      <form className="dialog__body" onSubmit={submit}>
        <label className="field">
          <span className="field__label">Name</span>
          <input className="input" value={name} maxLength={LIMITS.folderName} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>
        {!renaming && (
          <label className="field">
            <span className="field__label">Inside</span>
            <select className="input" value={parentId ?? ''} onChange={(e) => setParentId(e.target.value || null)}>
              <option value="">No parent (top level)</option>
              {options.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.path}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {renaming ? 'Rename' : 'Create folder'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

/** Pick a folder for an item. */
export function MoveDialog({
  title,
  folders,
  current,
  onSubmit,
  onNewFolder,
  onClose,
}: {
  title: string;
  folders: Folder[];
  current: string | null;
  onSubmit: (folderId: string | null) => Promise<void>;
  onNewFolder: () => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(current);
  const [busy, setBusy] = useState(false);
  const nodes = flattenFolders(folders);
  const rows: { id: string | null; name: string; depth: number }[] = [{ id: null, name: 'No folder', depth: 0 }, ...nodes];

  return (
    <ModalShell title={`Move “${title}”`} onClose={onClose}>
      <form
        className="dialog__body"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onSubmit(picked);
            onClose();
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="radio-list" role="radiogroup" aria-label="Folder">
          {rows.map((r) => (
            <label key={r.id ?? 'none'} className={picked === r.id ? 'radio-row is-on' : 'radio-row'} style={{ paddingLeft: 14 + r.depth * 22 }}>
              <input type="radio" name="folder" checked={picked === r.id} onChange={() => setPicked(r.id)} />
              <span className="radio-row__name">{r.name}</span>
              {current === r.id && <span className="muted small">Current</span>}
            </label>
          ))}
        </div>
        <div className="dialog__actions">
          <button type="button" className="link-btn" onClick={onNewFolder} style={{ marginRight: 'auto' }}>
            + New folder
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy || picked === current}>
            Move
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

/** "Are you sure?" for things that delete. */
export function ConfirmDialog({
  title,
  text,
  confirm,
  danger,
  onConfirm,
  onClose,
  children,
}: {
  children?: ReactNode;
  title: string;
  text: ReactNode;
  confirm: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <AlertDialog.Root open onOpenChange={(o) => !o && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="scrim" />
        <AlertDialog.Content className="dialog">
          <AlertDialog.Title className="dialog__title">{title}</AlertDialog.Title>
          <AlertDialog.Description className="dialog__text">{text}</AlertDialog.Description>
          {children}
          <div className="dialog__actions">
            <AlertDialog.Cancel asChild>
              <button className="btn">Cancel</button>
            </AlertDialog.Cancel>
            <button
              className={danger ? 'btn btn--danger' : 'btn btn--primary'}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onConfirm();
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {confirm}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** Name of this browser, shown next to each edit ("Edited on Work laptop"). */
export function DeviceDialog({ current, onSave, onClose }: { current: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(current);
  useEffect(() => setName(current), [current]);
  return (
    <ModalShell title="Name this device" description="Each edit shows where it was made, so you can tell work and home apart." onClose={onClose}>
      <form
        className="dialog__body"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(name);
          onClose();
        }}
      >
        <label className="field">
          <span className="field__label">Device name</span>
          <input className="input" value={name} maxLength={LIMITS.deviceName} onChange={(e) => setName(e.target.value)} placeholder="Work laptop" autoFocus />
        </label>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary">
            Save
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

/** Two versions side by side, after a conflict. */
export function CompareDialog({
  mine,
  theirs,
  theirsLabel,
  onClose,
}: {
  mine: string;
  theirs: string;
  theirsLabel: string;
  onClose: () => void;
}) {
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="scrim" />
        <Dialog.Content className="dialog dialog--wide">
          <div className="dialog__head">
            <Dialog.Title className="dialog__title">Compare versions</Dialog.Title>
            <Dialog.Close asChild>
              <button className="icon-btn" aria-label="Close">
                <X size={18} aria-hidden />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">Your version next to the saved one</Dialog.Description>
          <div className="compare">
            <div>
              <h3 className="compare__head">Yours, on this device</h3>
              <pre className="compare__text">{mine}</pre>
            </div>
            <div>
              <h3 className="compare__head">{theirsLabel}</h3>
              <pre className="compare__text">{theirs}</pre>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
