import type { ChannelType, InboundMessage, OutboundMessage } from '@mindinbox/shared';

export interface ChannelAdapter {
  readonly channel: Exclude<ChannelType, 'web'>;
  isConfigured(): boolean;
  verifyWebhook(request: Request, rawBody: string): Promise<boolean>;
  parseInbound(request: Request, rawBody: string): Promise<InboundMessage[]>;
  sendOutbound(message: OutboundMessage): Promise<void>;
}
