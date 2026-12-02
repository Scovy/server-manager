import { requestJson } from './client';
import type {
  DockerDisk,
  DockerImage,
  DockerNetwork,
  DockerVolume,
  ImagePruneResult,
} from '../types/dockerResources';

const BASE = '/api';

export async function fetchVolumes(): Promise<DockerVolume[]> {
  return requestJson<DockerVolume[]>(`${BASE}/volumes`, undefined, 'Failed to fetch volumes');
}

export async function createVolume(
  name: string,
  labels: Record<string, string> = {},
): Promise<DockerVolume> {
  const payload = await requestJson<{ status: string; volume: DockerVolume }>(
    `${BASE}/volumes`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, labels }),
    },
    'Failed to create volume',
  );
  return payload.volume;
}

export async function deleteVolume(name: string): Promise<void> {
  await requestJson<{ status: string }>(
    `${BASE}/volumes/${encodeURIComponent(name)}`,
    { method: 'DELETE' },
    'Failed to delete volume',
  );
}

export async function fetchNetworks(): Promise<DockerNetwork[]> {
  return requestJson<DockerNetwork[]>(`${BASE}/networks`, undefined, 'Failed to fetch networks');
}

export async function fetchDisks(): Promise<DockerDisk[]> {
  return requestJson<DockerDisk[]>(`${BASE}/disks`, undefined, 'Failed to fetch disks');
}

export async function deleteNetwork(id: string): Promise<void> {
  await requestJson<{ status: string }>(
    `${BASE}/networks/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    'Failed to delete network',
  );
}

export async function fetchImages(): Promise<DockerImage[]> {
  return requestJson<DockerImage[]>(`${BASE}/images`, undefined, 'Failed to fetch images');
}

export async function deleteImage(id: string): Promise<void> {
  await requestJson<{ status: string }>(
    `${BASE}/images/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    'Failed to delete image',
  );
}

export async function pruneImages(): Promise<ImagePruneResult> {
  return requestJson<ImagePruneResult>(
    `${BASE}/images/prune`,
    { method: 'POST' },
    'Failed to prune unused images',
  );
}
