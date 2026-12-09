import { CopyOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons';
import type { AuthorizationModel, Tuple, TupleKey } from '@openfga-admin/shared';
import { orphanReason, typeOf } from '@utils/tuples';
import { Button, Empty, message, Popconfirm, Space, Table, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ObjectTag, SubjectTag } from './SubjectTag';

const { Text } = Typography;

const tupleRowKey = (k: TupleKey) => `${k.user}|${k.relation}|${k.object}`;

interface TupleTableProps {
  tuples: Tuple[];
  loading?: boolean;
  /** Row selection is shown only when both are given. */
  selected?: TupleKey[];
  onSelect?: (keys: TupleKey[]) => void;
  onDelete: (key: TupleKey) => void;
  onEdit?: (key: TupleKey) => void;
  /** Used to flag tuples that no longer fit the model. */
  model?: AuthorizationModel;
  /** Called with a ref such as `role:CS#assignee` or `module:portal`. */
  onOpenRef: (ref: string) => void;
  /** Types that have a tab to jump to (role / module). */
  linkableTypes: string[];
  emptyText?: string;
  footer?: React.ReactNode;
}

export function TupleTable({
  tuples,
  loading,
  selected,
  onSelect,
  onDelete,
  onEdit,
  model,
  onOpenRef,
  linkableTypes,
  emptyText = 'No tuples',
  footer,
}: TupleTableProps) {
  const opener = (ref: string) =>
    linkableTypes.includes(typeOf(ref)) ? () => onOpenRef(ref) : undefined;

  const columns: ColumnsType<Tuple> = [
    {
      title: 'Subject',
      dataIndex: ['key', 'user'],
      key: 'user',
      width: '32%',
      render: (user: string) => <SubjectTag value={user} onOpen={opener(user)} />,
    },
    {
      title: 'Relation',
      dataIndex: ['key', 'relation'],
      key: 'relation',
      width: '16%',
      render: (relation: string, record) => {
        const reason = model ? orphanReason(record, model) : undefined;
        return (
          <Space size={4} wrap>
            <Text code>{relation}</Text>
            {reason && (
              <Tooltip title={reason}>
                <Tag color="warning" style={{ margin: 0 }}>
                  Not in model
                </Tag>
              </Tooltip>
            )}
          </Space>
        );
      },
    },
    {
      title: 'Object',
      dataIndex: ['key', 'object'],
      key: 'object',
      width: '28%',
      render: (object: string) => <ObjectTag value={object} onOpen={opener(object)} />,
    },
    {
      title: 'Condition',
      dataIndex: ['key', 'condition'],
      key: 'condition',
      width: '14%',
      render: (condition?: { name: string; context?: Record<string, unknown> }) =>
        condition ? (
          <Tooltip
            title={
              <pre style={{ margin: 0 }}>{JSON.stringify(condition.context ?? {}, null, 2)}</pre>
            }
          >
            <Tag>{condition.name}</Tag>
          </Tooltip>
        ) : (
          <Text type="secondary">None</Text>
        ),
    },
    {
      title: '',
      key: 'actions',
      width: 120,
      align: 'right',
      render: (_, record) => (
        <Space size={0}>
          <Tooltip title="Copy tuple">
            <Button
              type="text"
              size="small"
              aria-label="Copy tuple"
              icon={<CopyOutlined />}
              onClick={() => {
                navigator.clipboard.writeText(
                  `${record.key.user} ${record.key.relation} ${record.key.object}`
                );
                message.success('Copied to clipboard');
              }}
            />
          </Tooltip>
          {onEdit && (
            <Tooltip title="Edit tuple">
              <Button
                type="text"
                size="small"
                aria-label="Edit tuple"
                icon={<EditOutlined />}
                onClick={() => onEdit(record.key)}
              />
            </Tooltip>
          )}
          <Popconfirm
            title="Delete this tuple?"
            onConfirm={() => onDelete(record.key)}
            okText="Delete"
            okButtonProps={{ danger: true }}
          >
            <Button
              type="text"
              size="small"
              danger
              aria-label="Delete tuple"
              icon={<DeleteOutlined />}
            />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Table
      size="middle"
      columns={columns}
      dataSource={tuples}
      rowKey={(r) => tupleRowKey(r.key)}
      loading={loading}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} /> }}
      rowSelection={
        selected && onSelect
          ? {
              selectedRowKeys: selected.map(tupleRowKey),
              onChange: (_, records) => onSelect(records.map((r) => r.key)),
            }
          : undefined
      }
      pagination={{ pageSize: 50, showSizeChanger: false, hideOnSinglePage: true }}
      footer={footer ? () => footer : undefined}
    />
  );
}
