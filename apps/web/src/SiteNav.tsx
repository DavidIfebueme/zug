import { useEffect, useState, type ReactElement } from "react";

export interface NavItem {
  readonly href?: string;
  readonly label: string;
  readonly onClick?: () => void;
  readonly disabled?: boolean;
}

function NavLink({
  item,
  mobile,
  onNavigate
}: {
  readonly item: NavItem;
  readonly mobile: boolean;
  readonly onNavigate: () => void;
}): ReactElement {
  if (item.href !== undefined) {
    return (
      <a href={item.href} onClick={onNavigate}>
        {item.label}
      </a>
    );
  }
  return (
    <button
      type="button"
      className={mobile ? "nav-button nav-mobile-button" : "nav-button"}
      disabled={item.disabled}
      onClick={() => {
        item.onClick?.();
        onNavigate();
      }}
    >
      {item.label}
    </button>
  );
}

export function SiteNav({ items }: { readonly items: readonly NavItem[] }): ReactElement {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const close = (): void => {
    setOpen(false);
  };

  return (
    <nav className="nav site-nav" aria-label="Primary">
      <div className="nav-desktop">
        {items.map((item) => (
          <NavLink item={item} mobile={false} onNavigate={close} key={item.label} />
        ))}
      </div>
      <button
        type="button"
        className="nav-toggle"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        <span className="nav-toggle-bars" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </button>
      {open && (
        <div className="nav-mobile">
          {items.map((item) => (
            <NavLink item={item} mobile onNavigate={close} key={item.label} />
          ))}
        </div>
      )}
    </nav>
  );
}
