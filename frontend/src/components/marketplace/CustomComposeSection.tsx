import type { FormEvent } from 'react';
import { useI18n } from '../../i18n/LanguageProvider';

interface CustomComposeSectionProps {
  name: string;
  port: string;
  yaml: string;
  envText: string;
  deploying: boolean;
  error: string;
  onNameChange: (value: string) => void;
  onPortChange: (value: string) => void;
  onYamlChange: (value: string) => void;
  onEnvTextChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent) => void;
}

export default function CustomComposeSection({
  name,
  port,
  yaml,
  envText,
  deploying,
  error,
  onNameChange,
  onPortChange,
  onYamlChange,
  onEnvTextChange,
  onCancel,
  onSubmit,
}: CustomComposeSectionProps) {
  const { dict } = useI18n();

  return (
    <section className="ops-section">
      <div className="ops-section__head">
        <h2 className="ops-section__title">{dict.marketCustomTitle}</h2>
      </div>
      <div className="ops-section__body">
        <form className="marketplace-deploy" onSubmit={onSubmit}>
          {error ? (
            <div className="ops-note ops-note--error" role="alert">
              {error}
            </div>
          ) : null}
          <label>
            {dict.marketAppNameLabel}
            <input
              className="input"
              value={name}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder="my-stack"
              required
            />
          </label>
          <label>
            {dict.marketCustomPortLabel}
            <input
              className="input"
              type="number"
              min={1}
              max={65535}
              value={port}
              onChange={(e) => onPortChange(e.target.value)}
              placeholder="8080"
            />
          </label>
          <label>
            {dict.marketCustomYamlLabel}
            <textarea
              className="input marketplace-deploy__env"
              value={yaml}
              onChange={(e) => onYamlChange(e.target.value)}
              rows={8}
              required
            />
          </label>
          <label>
            {dict.marketEnvLabel}
            <textarea
              className="input marketplace-deploy__env"
              value={envText}
              onChange={(e) => onEnvTextChange(e.target.value)}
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
              {deploying ? dict.marketDeploying : dict.marketCustomDeployBtn}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
