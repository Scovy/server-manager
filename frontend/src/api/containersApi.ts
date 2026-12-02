import { requestJson } from './client';
import type {
  ComposeFilePayload,
  ContainerDetail,
  ContainerItem,
  ContainerStats,
  EnvTextPayload,
} from '../types/containers';

const BASE = '/api/containers';

export async function fetchContainers(includeStopped: boolean): Promise<ContainerItem[]> {
  const url = `${BASE}?all=${includeStopped ? 'true' : 'false'}`;
  return requestJson<ContainerItem[]>(url, undefined, 'Failed to fetch containers');
}

export async function fetchContainer(containerId: string): Promise<ContainerDetail> {
  return requestJson<ContainerDetail>(
    `${BASE}/${containerId}`,
    undefined,
    'Failed to fetch container details',
  );
}

export async function fetchContainerStats(containerId: string): Promise<ContainerStats> {
  return requestJson<ContainerStats>(
    `${BASE}/${containerId}/stats`,
    undefined,
    'Failed to fetch container stats',
  );
}

export async function runContainerAction(
  containerId: string,
  action: 'start' | 'stop' | 'restart' | 'kill',
): Promise<void> {
  await requestJson<{ status: string }>(
    `${BASE}/${containerId}/${action}`,
    { method: 'POST' },
    `Failed to ${action} container`,
  );
}

export async function removeContainer(containerId: string, removeVolumes: boolean): Promise<void> {
  const url = `${BASE}/${containerId}?volumes=${removeVolumes ? 'true' : 'false'}`;
  await requestJson<{ status: string }>(url, { method: 'DELETE' }, 'Failed to remove container');
}

export async function fetchCompose(containerId: string): Promise<ComposeFilePayload> {
  return requestJson<ComposeFilePayload>(
    `${BASE}/${containerId}/compose`,
    undefined,
    'Failed to fetch compose file',
  );
}

export async function updateCompose(containerId: string, content: string): Promise<void> {
  await requestJson<{ status: string }>(
    `${BASE}/${containerId}/compose`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    },
    'Failed to update compose file',
  );
}

export async function fetchEnvText(containerId: string): Promise<EnvTextPayload> {
  return requestJson<EnvTextPayload>(
    `${BASE}/${containerId}/env?format=text`,
    undefined,
    'Failed to fetch env file',
  );
}

export async function updateEnvText(containerId: string, content: string): Promise<void> {
  await requestJson<{ status: string }>(
    `${BASE}/${containerId}/env`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ env: content }),
    },
    'Failed to update env file',
  );
}

export async function applyContainerChanges(containerId: string): Promise<string> {
  const payload = await requestJson<{ status: string; output: string }>(
    `${BASE}/${containerId}/apply`,
    { method: 'POST' },
    'Failed to apply compose changes',
  );
  return payload.output;
}

export async function updateContainerStack(containerId: string): Promise<string> {
  const payload = await requestJson<{ status: string; output: string }>(
    `${BASE}/${containerId}/update`,
    { method: 'POST' },
    'Failed to update container stack',
  );
  return payload.output;
}
