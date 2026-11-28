import type { ReactNode } from "react";

export function PageHeading({ title, context, description, actions }: {
  title: ReactNode;
  context?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="ui-page-heading">
      <div>
        {context && <p className="tour-eyebrow">{context}</p>}
        <h1>{title}</h1>
        {description && <p className="ui-page-description">{description}</p>}
      </div>
      {actions && <div className="ui-actions">{actions}</div>}
    </header>
  );
}
