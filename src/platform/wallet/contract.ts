// Wallet contract interface - isolates payment authorization from implementation

export interface PaymentRequirements {
  x402Version: number;
  error?: string;
  resource?: {
    url: string;
    description?: string;
  };
  accepts: Array<{
    scheme: string;
    network: string;
    amount: string;
    payTo: string;
    maxTimeoutSeconds: number;
    asset: string;
    extra?: {
      name: string;
      version: string;
    };
    protocolVersion?: number;
  }>;
  protocolVersion?: number;
}

export interface PaymentAuthorization {
  status: string;
  x402Version: number;
  paymentPayload: any;
  paymentRequirements: any;
}

export interface WalletTools {
  /**
   * Sign an x402 payment authorization
   * @param requirements - Payment requirements from merchant
   * @param autoApprove - Auto-approve without confirmation
   */
  authorizePayment(
    requirements: PaymentRequirements,
    autoApprove?: boolean
  ): Promise<PaymentAuthorization>;
}
