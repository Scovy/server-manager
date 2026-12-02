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

  function getVolumeOwner(volume: DockerVolume): string {
    if (volume.used_by.length > 0) return volume.used_by.join(', ');
    if (volume.app_hint) return volume.app_hint;
    return /^[a-f0-9]{32,64}$/.test(volume.name) ? dict.storageAnonymousVol : '—';
  }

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

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">{dict.storageVolumesTitle}</h2>
        </div>
        <div className="ops-section__body">
          <form className="docker-resource-create" onSubmit={(e) => void onCreateVolume(e)}>
            <input
              className="input"
              value={newVolumeName}
              onChange={(e) => setNewVolumeName(e.target.value)}
              placeholder={dict.storageVolumeNamePlaceholder}
              disabled={creating}
            />
            <button type="submit" className="btn btn-primary" disabled={creating || !newVolumeName.trim()}>
              {creating ? dict.storageCreatingVolume : dict.storageCreateVolume}
            </button>
          </form>
          <div className="ops-scroll" role="region" aria-label={dict.storageVolumesTableAria} tabIndex={0}>
            <table className="ops-table docker-resource-table">
              <thead>
                <tr>
                  <th scope="col">{dict.storageColName}</th>
                  <th scope="col">{dict.storageColUsedBy}</th>
                  <th scope="col">{dict.storageColDriver}</th>
                  <th scope="col">{dict.storageColRefs}</th>
                  <th scope="col">{dict.storageColSize}</th>
                  <th scope="col">{dict.storageColMountpoint}</th>
                  <th scope="col">{dict.storageColActions}</th>
                </tr>
              </thead>
              <tbody>
                {volumes.map((volume) => {
                  const busy = deletingKey === `vol:${volume.name}`;
                  return (
                    <tr key={volume.name}>
                      <td>
                        <span
                          className="docker-resource-table__truncate docker-resource-table__truncate--name"
                          title={volume.name}
                        >
                          {volume.name}
                        </span>
                      </td>
                      <td>
                        <span
                          className="docker-resource-table__truncate docker-resource-table__truncate--owner"
                          title={getVolumeOwner(volume)}
                        >
                          {getVolumeOwner(volume)}
                        </span>
                      </td>
                      <td>{volume.driver}</td>
                      <td>{volume.ref_count}</td>
                      <td>{formatBytes(volume.size_bytes, locale)}</td>
                      <td>
                        {volume.mountpoint ? (
                          <span
                            className="docker-resource-table__truncate docker-resource-table__truncate--mountpoint"
                            title={volume.mountpoint}
                          >
                            {volume.mountpoint}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`btn ${volume.in_use ? 'btn-secondary' : 'btn-danger'}`}
                          onClick={() => setPendingDelete({ kind: 'volume', name: volume.name })}
                          disabled={volume.in_use || busy}
                          title={volume.in_use ? dict.storageInUse : dict.commonDelete}
                        >
                          {volume.in_use ? dict.storageInUse : dict.commonDelete}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {loading && volumes.length === 0 ? <p className="ops-empty">{dict.storageLoadingVolumes}</p> : null}
          {!loading && volumes.length === 0 ? <p className="ops-empty">{dict.storageNoVolumes}</p> : null}
        </div>
      </section>

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">{dict.storageDisksTitle}</h2>
        </div>
        <div className="ops-section__body">
          <div className="ops-scroll" role="region" aria-label={dict.storageDisksTableAria} tabIndex={0}>
            <table className="ops-table docker-resource-table">
              <thead>
                <tr>
                  <th scope="col">{dict.storageColMountpoint}</th>
                  <th scope="col">{dict.storageColDevice}</th>
                  <th scope="col">{dict.storageColFs}</th>
                  <th scope="col">{dict.storageColUsed}</th>
                  <th scope="col">{dict.storageColTotal}</th>
                  <th scope="col">{dict.storageColFree}</th>
                  <th scope="col">{dict.storageColUsage}</th>
                </tr>
              </thead>
              <tbody>
                {disks.map((disk) => (
                  <tr key={`${disk.device}-${disk.mountpoint}`}>
                    <td>
                      <span
                        className="docker-resource-table__truncate docker-resource-table__truncate--mountpoint"
                        title={disk.mountpoint}
                      >
                        {disk.mountpoint}
                      </span>
                    </td>
                    <td>
                      {disk.device ? (
                        <span
                          className="docker-resource-table__truncate docker-resource-table__truncate--device"
                          title={disk.device}
                        >
                          {disk.device}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{disk.fstype || '—'}</td>
                    <td>{formatBytes(disk.used_bytes, locale)}</td>
                    <td>{formatBytes(disk.total_bytes, locale)}</td>
                    <td>{formatBytes(disk.free_bytes, locale)}</td>
                    <td>{disk.percent.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {loading && disks.length === 0 ? <p className="ops-empty">{dict.storageLoadingDisks}</p> : null}
          {!loading && disks.length === 0 ? <p className="ops-empty">{dict.storageNoDisks}</p> : null}
        </div>
      </section>

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">{dict.storageNetworksTitle}</h2>
        </div>
        <div className="ops-section__body">
          <div className="ops-scroll" role="region" aria-label={dict.storageNetworksTableAria} tabIndex={0}>
            <table className="ops-table docker-resource-table">
              <thead>
                <tr>
                  <th scope="col">{dict.storageColName}</th>
                  <th scope="col">{dict.storageColDriver}</th>
                  <th scope="col">{dict.storageColContainers}</th>
                  <th scope="col">{dict.storageColActions}</th>
                </tr>
              </thead>
              <tbody>
                {networks.map((network) => {
                  const locked = network.protected || network.containers > 0;
                  const busy = deletingKey === `net:${network.id}`;
                  return (
                    <tr key={network.id}>
                      <td>{network.name}</td>
                      <td>{network.driver}</td>
                      <td>{network.containers}</td>
                      <td>
                        <button
                          type="button"
                          className={`btn ${locked ? 'btn-secondary' : 'btn-danger'}`}
                          onClick={() =>
                            setPendingDelete({ kind: 'network', id: network.id, name: network.name })
                          }
                          disabled={locked || busy}
                          title={
                            network.protected
                              ? dict.storageProtected
                              : network.containers > 0
                                ? dict.storageInUse
                                : dict.commonDelete
                          }
                        >
                          {network.protected
                            ? dict.storageProtected
                            : network.containers > 0
                              ? dict.storageInUse
                              : dict.commonDelete}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {loading && networks.length === 0 ? <p className="ops-empty">{dict.storageLoadingNetworks}</p> : null}
          {!loading && networks.length === 0 ? <p className="ops-empty">{dict.storageNoNetworks}</p> : null}
        </div>
      </section>

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">{dict.storageImagesTitle}</h2>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void handlePruneImages()}
            disabled={pruning || loading}
          >
            {pruning ? dict.storagePruningImages : dict.storagePruneImages}
          </button>
        </div>
        <div className="ops-section__body">
          <div className="ops-scroll" role="region" aria-label={dict.storageImagesTableAria} tabIndex={0}>
            <table className="ops-table docker-resource-table">
              <thead>
                <tr>
                  <th scope="col">{dict.storageColTag}</th>
                  <th scope="col">{dict.storageColId}</th>
                  <th scope="col">{dict.storageColSize}</th>
                  <th scope="col">{dict.storageColActions}</th>
                </tr>
              </thead>
              <tbody>
                {images.map((image) => {
                  const label = image.tags[0] || `<none> (${image.id})`;
                  const busy = deletingKey === `img:${image.id}`;
                  return (
                    <tr key={image.full_id || image.id}>
                      <td>
                        <span
                          className="docker-resource-table__truncate docker-resource-table__truncate--name"
                          title={image.tags.join(', ') || image.id}
                        >
                          {label}
                        </span>
                      </td>
                      <td>{image.id}</td>
                      <td>{formatBytes(image.size_bytes, locale)}</td>
                      <td>
                        <button
                          type="button"
                          className={`btn ${image.in_use ? 'btn-secondary' : 'btn-danger'}`}
                          disabled={image.in_use || busy}
                          onClick={() => setPendingDelete({ kind: 'image', id: image.id, name: label })}
                        >
                          {image.in_use ? dict.storageInUse : dict.commonDelete}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {loading && images.length === 0 ? <p className="ops-empty">{dict.storageLoadingImages}</p> : null}
          {!loading && images.length === 0 ? <p className="ops-empty">{dict.storageNoImages}</p> : null}
        </div>
      </section>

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
