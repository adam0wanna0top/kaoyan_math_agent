export type StudyDialogAction = {
  label: string;
  kind: "primary" | "secondary" | "danger";
  onSelect?: () => void | Promise<void>;
};

export type StudyDialogSpec = {
  title: string;
  body: string;
  actions: StudyDialogAction[];
};

/** 书架上的提示框：导入失败、删除确认。 */
export function StudyDialog({ spec, onClose }: { spec: StudyDialogSpec; onClose: () => void }) {
  return (
    <div className="study-scrim" role="presentation">
      <div className="study-dialog" role="alertdialog" aria-modal="true" aria-label={spec.title}>
        <h3>{spec.title}</h3>
        <p>{spec.body}</p>
        <div className="study-dialog-row">
          {spec.actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={`study-btn ${action.kind}`}
              onClick={() => {
                onClose();
                void action.onSelect?.();
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
