import { UploadOutlined } from '@ant-design/icons';
import { useWriteTuples } from '@api/openfga';
import type { TupleKey } from '@openfga-admin/shared';
import {
  Alert,
  App,
  Button,
  Drawer,
  message,
  Progress,
  Space,
  Steps,
  Table,
  Typography,
  Upload,
} from 'antd';
import { useState } from 'react';

const { Text } = Typography;

interface BulkImportDrawerProps {
  open: boolean;
  onClose: () => void;
  onComplete: () => void;
}

export function BulkImportDrawer({ open, onClose, onComplete }: BulkImportDrawerProps) {
  const { notification } = App.useApp();
  const [currentStep, setCurrentStep] = useState(0);
  const [parsedTuples, setParsedTuples] = useState<TupleKey[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [importProgress, setImportProgress] = useState(0);
  const [isImporting, setIsImporting] = useState(false);

  const writeTuples = useWriteTuples();

  const handleFileUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      parseContent(content, file.name.endsWith('.json') ? 'json' : 'csv');
    };
    reader.readAsText(file);
    return false;
  };

  const parseContent = (content: string, format: 'csv' | 'json') => {
    const tuples: TupleKey[] = [];
    const parseErrors: string[] = [];

    try {
      if (format === 'json') {
        const data = JSON.parse(content);
        const items = Array.isArray(data) ? data : data.tuples || data.tuple_keys || [];
        items.forEach(
          (item: { user?: string; relation?: string; object?: string }, idx: number) => {
            if (item.user && item.relation && item.object) {
              tuples.push({ user: item.user, relation: item.relation, object: item.object });
            } else {
              parseErrors.push(`Row ${idx + 1}: Missing required fields`);
            }
          }
        );
      } else {
        const lines = content.trim().split('\n');
        const hasHeader = lines[0]?.toLowerCase().includes('user');
        const dataLines = hasHeader ? lines.slice(1) : lines;

        dataLines.forEach((line, idx) => {
          const parts = line.split(',').map((p) => p.trim().replace(/^["']|["']$/g, ''));
          if (parts.length >= 3) {
            tuples.push({ user: parts[0], relation: parts[1], object: parts[2] });
          } else {
            parseErrors.push(`Row ${idx + 1}: Expected 3 columns, got ${parts.length}`);
          }
        });
      }
    } catch (e) {
      parseErrors.push(`Parse error: ${(e as Error).message}`);
    }

    setParsedTuples(tuples);
    setErrors(parseErrors);
    if (tuples.length > 0) {
      setCurrentStep(1);
    }
  };

  const handleImport = async () => {
    setIsImporting(true);
    setImportProgress(0);

    const batchSize = 100;
    const batches = [];
    for (let i = 0; i < parsedTuples.length; i += batchSize) {
      batches.push(parsedTuples.slice(i, i + batchSize));
    }

    let successCount = 0;
    const importErrors: string[] = [];

    for (let i = 0; i < batches.length; i++) {
      try {
        await writeTuples.mutateAsync({ writes: batches[i] });
        successCount += batches[i].length;
      } catch (e) {
        importErrors.push(`Batch ${i + 1}: ${(e as Error).message}`);
      }
      setImportProgress(Math.round(((i + 1) / batches.length) * 100));
    }

    setIsImporting(false);
    setErrors(importErrors);

    if (importErrors.length === 0) {
      notification.success({
        message: 'Import Complete',
        description: (
          <>
            <Text>{`Successfully imported ${successCount} tuples`}</Text>
            <br />
            <Text type="secondary" style={{ fontSize: 12 }}>
              Permission changes may take a moment to propagate.
            </Text>
          </>
        ),
        duration: 5,
      });
      setCurrentStep(2);
    } else {
      message.warning(`Imported ${successCount} tuples with ${importErrors.length} errors`);
    }
  };

  const resetImport = () => {
    setCurrentStep(0);
    setParsedTuples([]);
    setErrors([]);
    setImportProgress(0);
  };

  return (
    <Drawer
      title="Bulk Import Tuples"
      open={open}
      onClose={onClose}
      width={600}
      footer={
        <Space>
          <Button onClick={onClose}>Cancel</Button>
          {currentStep === 1 && (
            <Button type="primary" onClick={handleImport} loading={isImporting}>
              Import {parsedTuples.length} Tuples
            </Button>
          )}
          {currentStep === 2 && (
            <Button type="primary" onClick={onComplete}>
              Done
            </Button>
          )}
        </Space>
      }
    >
      <Steps
        current={currentStep}
        style={{ marginBottom: 24 }}
        items={[{ title: 'Upload' }, { title: 'Preview' }, { title: 'Complete' }]}
      />

      {currentStep === 0 && (
        <Space orientation="vertical" style={{ width: '100%' }}>
          <Upload.Dragger
            accept=".csv,.json"
            beforeUpload={handleFileUpload}
            showUploadList={false}
          >
            <p className="ant-upload-drag-icon">
              <UploadOutlined style={{ fontSize: 48, color: '#1890ff' }} />
            </p>
            <p className="ant-upload-text">Click or drag file to upload</p>
            <p className="ant-upload-hint">Supports CSV or JSON format</p>
          </Upload.Dragger>

          <Alert
            message="Supported Formats"
            description={
              <>
                <Text strong>CSV:</Text> user,relation,object (with optional header)
                <br />
                <Text strong>JSON:</Text> {`[{"user": "...", "relation": "...", "object": "..."}]`}
              </>
            }
            type="info"
          />
        </Space>
      )}

      {currentStep === 1 && (
        <Space orientation="vertical" style={{ width: '100%' }}>
          <Alert
            message={`Found ${parsedTuples.length} tuples to import`}
            type={errors.length > 0 ? 'warning' : 'success'}
            showIcon
          />

          {errors.length > 0 && (
            <Alert
              message={`${errors.length} parsing errors`}
              description={errors.slice(0, 5).join('\n')}
              type="error"
            />
          )}

          {isImporting && <Progress percent={importProgress} />}

          <Table
            size="small"
            dataSource={parsedTuples.slice(0, 10)}
            rowKey={(r) => `${r.user}-${r.relation}-${r.object}`}
            columns={[
              { title: 'User', dataIndex: 'user', ellipsis: true },
              { title: 'Relation', dataIndex: 'relation' },
              { title: 'Object', dataIndex: 'object', ellipsis: true },
            ]}
            pagination={false}
            footer={() =>
              parsedTuples.length > 10 ? (
                <Text type="secondary">...and {parsedTuples.length - 10} more</Text>
              ) : null
            }
          />
        </Space>
      )}

      {currentStep === 2 && (
        <Alert
          message="Import Complete"
          description={`Successfully imported tuples. ${errors.length > 0 ? `${errors.length} batches had errors.` : ''}`}
          type="success"
          showIcon
          action={<Button onClick={resetImport}>Import More</Button>}
        />
      )}
    </Drawer>
  );
}
