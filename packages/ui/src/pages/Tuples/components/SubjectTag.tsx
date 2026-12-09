import { type SubjectKind, subjectKind } from '@utils/tuples';
import { Tag, Tooltip, theme } from 'antd';
import './SubjectTag.css';

const KIND_LABEL: Record<SubjectKind, string> = {
  user: 'User',
  userset: 'Userset (everyone holding the relation)',
  wildcard: 'Wildcard (every user)',
};

function useKindStyle(kind: SubjectKind) {
  const { token } = theme.useToken();
  const palette = {
    user: { bg: token.colorInfoBg, fg: token.colorInfoText, border: token.colorInfoBorder },
    userset: {
      bg: token.colorPrimaryBg,
      fg: token.colorPrimaryText,
      border: token.colorPrimaryBorder,
    },
    wildcard: {
      bg: token.colorWarningBg,
      fg: token.colorWarningText,
      border: token.colorWarningBorder,
    },
  }[kind];
  return {
    background: palette.bg,
    color: palette.fg,
    borderColor: palette.border,
    fontFamily: token.fontFamilyCode,
    fontSize: 12,
    margin: 0,
  };
}

interface RefTagProps {
  value: string;
  kind: SubjectKind | 'object';
  /** When set the tag is a button that jumps to the related tab. */
  onOpen?: () => void;
}

function RefTag({ value, kind, onOpen }: RefTagProps) {
  const style = useKindStyle(kind === 'object' ? 'user' : kind);
  const { token } = theme.useToken();
  const objectStyle =
    kind === 'object'
      ? { background: token.colorFillTertiary, color: token.colorText, borderColor: 'transparent' }
      : {};
  const label = kind === 'object' ? 'Object' : KIND_LABEL[kind];
  const tag = (
    <Tag
      className="tuple-ref"
      style={{
        ...style,
        ...objectStyle,
        maxWidth: '100%',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        cursor: onOpen ? 'pointer' : 'default',
      }}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (onOpen && (e.key === 'Enter' || e.key === ' ')) onOpen();
      }}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
    >
      {value}
    </Tag>
  );
  return <Tooltip title={`${label}: ${value}`}>{tag}</Tooltip>;
}

export function SubjectTag({ value, onOpen }: { value: string; onOpen?: () => void }) {
  return <RefTag value={value} kind={subjectKind(value)} onOpen={onOpen} />;
}

export function ObjectTag({ value, onOpen }: { value: string; onOpen?: () => void }) {
  return <RefTag value={value} kind="object" onOpen={onOpen} />;
}
