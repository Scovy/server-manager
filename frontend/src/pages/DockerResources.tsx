import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  createVolume,
  deleteImage,
  deleteNetwork,
  deleteVolume,
  fetchDisks,
  fetchImages,
  fetchNetworks,
  fetchVolumes,
  pruneImages,
} from '../api/dockerResourcesApi';
import ConfirmDialog from '../components/ConfirmDialog';
import StorageDisksSection from '../components/storage/StorageDisksSection';
import StorageImagesSection from '../components/storage/StorageImagesSection';
import StorageNetworksSection from '../components/storage/StorageNetworksSection';
import StorageVolumesSection from '../components/storage/StorageVolumesSection';
import { fill } from '../i18n/dictionary';
import { useI18n } from '../i18n/LanguageProvider';
import type { DockerDisk, DockerImage, DockerNetwork, DockerVolume } from '../types/dockerResources';
import { formatBytes } from '../utils/format';
import './DockerResources.css';

type PendingDelete =
  | { kind: 'volume'; name: string }
  | { kind: 'network'; id: string; name: string }
  | { kind: 'image'; id: string; name: string }
  | null;

export default function DockerResources() {
  const { dict, locale } = useI18n();
  const [volumes, setVolumes] = useState<DockerVolume[]>([]);
  const [disks, setDisks] = useState<DockerDisk[]>([]);
  const [networks, setNetworks] = useState<DockerNetwork[]>([]);
  const [images, setImages] = useState<DockerImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [deletingKey, setDeletingKey] = useState('');
  const [pendingDelete, setPendingDelete] = useState<PendingDelete>(null);
  const [newVolumeName, setNewVolumeName] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadResources = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [volRes, diskRes, netRes, imgRes] = await Promise.allSettled([
        fetchVolumes(),
        fetchDisks(),
        fetchNetworks(),
        fetchImages(),
      ]);

      const errors: string[] = [];
      if (volRes.status === 'fulfilled') {
        setVolumes(volRes.value);
      } else {
        errors.push(volRes.reason instanceof Error ? volRes.reason.message : 'Failed to load volumes');
      }

      if (diskRes.status === 'fulfilled') {
        setDisks(diskRes.value);
      } else {
        errors.push(diskRes.reason instanceof Error ? diskRes.reason.message : 'Failed to load disks');
      }

      if (netRes.status === 'fulfilled') {
        setNetworks(netRes.value);
      } else {
        errors.push(netRes.reason instanceof Error ? netRes.reason.message : 'Failed to load networks');
      }

      if (imgRes.status === 'fulfilled') {
        setImages(imgRes.value ?? []);
      }

      if (errors.length > 0) {
        setError(Array.from(new Set(errors)).join(' · '));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadResources();
  }, [loadResources]);

  async function onCreateVolume(event: FormEvent) {
    event.preventDefault();
    const candidate = newVolumeName.trim();
    if (!candidate) {
      setError(dict.storageVolumeNameRequired);
      return;
    }

    setCreating(true);
    setError('');
    setMessage('');
    try {
      await createVolume(candidate, {
        'com.homelab.managed': 'true',
        'com.homelab.scope': 'storage-panel',
      });
      setMessage(fill(dict.storageVolumeCreated, { name: candidate }));
      setNewVolumeName('');
      await loadResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create volume');
    } finally {
      setCreating(false);
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete) return;
    const target = pendingDelete;
    const busyId =
      target.kind === 'volume'
        ? `vol:${target.name}`
        : target.kind === 'network'
          ? `net:${target.id}`
          : `img:${target.id}`;
    setDeletingKey(busyId);
    setError('');
    setMessage('');
    try {
      if (target.kind === 'volume') {
        await deleteVolume(target.name);
        setMessage(fill(dict.storageVolumeRemoved, { name: target.name }));
      } else if (target.kind === 'network') {
        await deleteNetwork(target.id);
        setMessage(fill(dict.storageNetworkRemoved, { name: target.name }));
      } else {
        await deleteImage(target.id);
        setMessage(dict.storageImageRemoved);
      }
      setPendingDelete(null);
      await loadResources();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : target.kind === 'volume'
            ? 'Failed to delete volume'
            : target.kind === 'network'
              ? 'Failed to delete network'
              : 'Failed to delete image',
      );
      setPendingDelete(null);
    } finally {
      setDeletingKey('');
    }
  }

  async function handlePruneImages() {
    setPruning(true);
    setError('');
    setMessage('');
    try {
      const res = await pruneImages();
      setMessage(
        fill(dict.storagePrunedNotice, {
          count: res.deleted_count,
          size: formatBytes(res.reclaimed_bytes, locale),
        }),
      );
      await loadResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to prune images');
    } finally {
      setPruning(false);
    }
  }

  return (
    <div className="ops-page">
      <div className="ops-head">
        <h1 className="ops-head__title">{dict.storageTitle}</h1>
        <p className="ops-head__lede">{dict.storageSubtitle}</p>
      </div>

      <div className="ops-toolbar">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void loadResources()}
          disabled={loading}
        >
          {loading ? dict.commonRefreshing : dict.commonRefresh}
        </button>
      </div>

      {error ? (
        <div className="ops-note ops-note--error" role="alert">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="ops-note ops-note--ok" role="status">
          {message}
        </div>
      ) : null}

      <StorageVolumesSection
        volumes={volumes}
        loading={loading}
        creating={creating}
        newVolumeName={newVolumeName}
        deletingKey={deletingKey}
        onVolumeNameChange={setNewVolumeName}
        onCreateVolume={(e) => void onCreateVolume(e)}
        onRequestDelete={(name) => setPendingDelete({ kind: 'volume', name })}
      />

      <StorageDisksSection disks={disks} loading={loading} />

      <StorageNetworksSection
        networks={networks}
        loading={loading}
        deletingKey={deletingKey}
        onRequestDelete={(id, name) => setPendingDelete({ kind: 'network', id, name })}
      />

      <StorageImagesSection
        images={images}
        loading={loading}
        pruning={pruning}
        deletingKey={deletingKey}
        onPrune={() => void handlePruneImages()}
        onRequestDelete={(id, name) => setPendingDelete({ kind: 'image', id, name })}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        title={
          pendingDelete?.kind === 'volume'
            ? fill(dict.storageDeleteVolTitle, { name: pendingDelete.name })
            : pendingDelete?.kind === 'network'
              ? fill(dict.storageDeleteNetTitle, { name: pendingDelete.name })
              : pendingDelete
                ? fill(dict.storageDeleteImgTitle, { name: pendingDelete.name })
                : ''
        }
        description={
          pendingDelete?.kind === 'volume'
            ? dict.storageDeleteVolDesc
            : pendingDelete?.kind === 'network'
              ? dict.storageDeleteNetDesc
              : dict.storageDeleteImgDesc
        }
        confirmLabel={dict.commonDelete}
        cancelLabel={dict.commonCancel}
        danger
        busy={deletingKey !== ''}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
