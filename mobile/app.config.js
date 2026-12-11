module.exports = ({ config }) => {
  const merchantId = process.env.APPLE_PAY_MERCHANT_ID;
  return {
    ...config,
    ios: { ...config.ios, entitlements: {
      ...config.ios?.entitlements,
      ...(merchantId ? { 'com.apple.developer.in-app-payments': [merchantId] } : {}),
    } },
  };
};
