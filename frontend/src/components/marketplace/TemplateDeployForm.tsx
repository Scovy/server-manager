import type { FormEvent } from 'react';
import { fill } from '../../i18n/dictionary';
import { useI18n } from '../../i18n/LanguageProvider';
import type { MarketplaceTemplate } from '../../types/marketplace';

interface TemplateDeployFormProps {
  template: MarketplaceTemplate;
  appName: string;
  hostPort: string;
  envText: string;
  volumesText: string;
  deploying: boolean;
  error: string;
  preflightErrors: string[];
  onAppNameChange: (value: string) => void;
  onHostPortChange: (value: string) => void;
  onEnvTextChange: (value: string) => void;
  onVolumesTextChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent) => void;
}

export default function TemplateDeployForm({
  template,
  appName,
  hostPort,
  envText,
  volumesText,
  deploying,
  error,
  preflightErrors,
  onAppNameChange,
  onHostPortChange,
  onEnvTextChange,
  onVolumesTextChange,
  onCancel,
  onSubmit,
}: TemplateDeployFormProps) {
  const { dict } = useI18n();

  return (
    <form className="marketplace-deploy" onSubmit={onSubmit}>
      <h4>{fill(dict.marketDeployModalTitle, { name: template.name })}</h4>
      {error ? (
        <div className="ops-note ops-note--error" role="alert">
          {error}
        </div>
      ) : null}
      {preflightErrors.length > 0 ? (
        <div className="ops-note ops-note--error" role="alert">
          {preflightErrors.join(' ')}
        </div>
      ) : null}
      <label>
        {dict.marketAppNameLabel}
        <input
          className="input"
          value={appName}
          onChange={(e) => onAppNameChange(e.target.value)}
          placeholder="my-app"
        />
      </label>
      <label>
        {dict.marketHostPortLabel}
        <input
          className="input"
          type="number"
          value={hostPort}
          onChange={(e) => onHostPortChange(e.target.value)}
          min={1}
          max={65535}
        />
        <span className="ops-section__hint">
          {fill(dict.marketContainerPortHint, { port: template.container_port })}
        </span>
      </label>
      <label>
        {dict.marketEnvLabel}
        <textarea
          className="input marketplace-deploy__env"
          value={envText}
          onChange={(e) => onEnvTextChange(e.target.value)}
        />
      </label>
      <label>
        {dict.marketVolumesLabel}
        <textarea
          className="input marketplace-deploy__env"
          value={volumesText}
          onChange={(e) => onVolumesTextChange(e.target.value)}
          placeholder="gitea_data:/data"
        />
      </label>
      <div className="marketplace-deploy__actions">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onCancel}
          disabled={deploying}
        >
          {dict.commonCancel}
        </button>
        <button type="submit" className="btn btn-primary" disabled={deploying}>
          {deploying ? dict.marketDeploying : dict.marketDeployNowBtn}
        </button>
      </div>
    </form>
  );
}
