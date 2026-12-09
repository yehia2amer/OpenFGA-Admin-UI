import { SearchOutlined } from '@ant-design/icons';
import { useUserTuples } from '@api/openfga';
import type { AuthorizationModel, TupleKey } from '@openfga-admin/shared';
import { idOf, normalizeUser } from '@utils/tuples';
import { Alert, Card, Collapse, Empty, Input, Space, Spin, Switch, Typography } from 'antd';
import { useMemo, useState } from 'react';
import { ObjectTag } from './SubjectTag';
import { TupleTable } from './TupleTable';

const { Text } = Typography;

interface UserLookupProps {
  user: string;
  onUserChange: (user: string) => void;
  types: string[];
  linkableTypes: string[];
  onOpenRef: (ref: string) => void;
  onDelete: (key: TupleKey) => void;
  onEdit: (key: TupleKey) => void;
  model?: AuthorizationModel;
  showOrphans: boolean;
  onShowOrphans: (show: boolean) => void;
}

export function UserLookup({
  user,
  onUserChange,
  types,
  linkableTypes,
  onOpenRef,
  onDelete,
  onEdit,
  model,
  showOrphans,
  onShowOrphans,
}: UserLookupProps) {
  const [draft, setDraft] = useState(user);
  const normalized = normalizeUser(user);
  const {
    data: groups,
    isLoading,
    isFetching,
  } = useUserTuples(normalized, types, model, showOrphans);

  const roleTuples = useMemo(() => groups?.find((g) => g.type === 'role')?.tuples ?? [], [groups]);
  const total = groups?.reduce((n, g) => n + g.tuples.length, 0) ?? 0;
  const orphanTotal = groups?.reduce((n, g) => n + g.orphans, 0) ?? 0;

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Card size="small">
        <Input.Search
          size="large"
          allowClear
          value={draft}
          prefix={<SearchOutlined />}
          placeholder="user:<uuid> or just the uuid"
          enterButton="Find"
          loading={isFetching}
          onChange={(e) => {
            setDraft(e.target.value);
            if (!e.target.value) onUserChange('');
          }}
          onSearch={(v) => onUserChange(v.trim())}
        />
        {normalized && (
          <Space style={{ marginTop: 8 }} size="large" wrap>
            <Text type="secondary">
              Searching every object type for <Text code>{normalized}</Text>
            </Text>
            <Space size={8}>
              <Switch size="small" checked={showOrphans} onChange={onShowOrphans} />
              <Text type="secondary" className="tuple-count">
                Show orphaned ({orphanTotal})
              </Text>
            </Space>
          </Space>
        )}
      </Card>

      {!normalized && (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="Enter a user to see their roles and every other tuple they hold"
        />
      )}

      {normalized && isLoading && <Spin />}

      {normalized && groups && total === 0 && !groups.some((g) => g.error) && (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            orphanTotal > 0
              ? `${normalized} has no tuples in the current model (${orphanTotal} orphaned hidden)`
              : `${normalized} has no tuples in this store`
          }
        />
      )}

      {roleTuples.length > 0 && (
        <Card size="small" title={`Roles (${roleTuples.length})`}>
          <Space wrap>
            {roleTuples.map((t) => (
              <ObjectTag
                key={t.key.object}
                value={idOf(t.key.object)}
                onOpen={() => onOpenRef(t.key.object)}
              />
            ))}
          </Space>
        </Card>
      )}

      {groups && groups.length > 0 && (
        <Collapse
          defaultActiveKey={groups.map((g) => g.type)}
          items={groups.map((g) => ({
            key: g.type,
            label: (
              <Space>
                <Text strong>{g.type}</Text>
                <Text type="secondary" className="tuple-count">
                  {g.tuples.length}
                </Text>
              </Space>
            ),
            children: g.error ? (
              <Alert type="error" showIcon title={`Could not read ${g.type}: ${g.error}`} />
            ) : (
              <>
                {g.truncated && (
                  <Alert
                    type="warning"
                    showIcon
                    style={{ marginBottom: 8 }}
                    title="Stopped early: more tuples exist for this type than were loaded"
                  />
                )}
                <TupleTable
                  tuples={g.tuples}
                  onDelete={onDelete}
                  onEdit={onEdit}
                  model={model}
                  onOpenRef={onOpenRef}
                  linkableTypes={linkableTypes}
                />
              </>
            ),
          }))}
        />
      )}
    </Space>
  );
}
