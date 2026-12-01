import { useState } from 'react';

export default function PaymentMethod({ amount = 0, onClose }) {
  const [selectedMethod, setSelectedMethod] = useState('bank_transfer');

  return (
    <div className="bg-white rounded-2xl shadow-xl p-6 max-w-md w-full">
      <div className="text-center mb-5">
        <div className="text-4xl mb-2">💳</div>
        <h2 className="text-2xl font-bold">Choose how to pay</h2>
        <p className="text-sm text-gray-600 mt-1">Amount: ETB {Number(amount || 0).toLocaleString()}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-5">
        <button type="button" onClick={() => setSelectedMethod('bank_transfer')}
          className={`border-2 rounded-xl p-4 text-left ${selectedMethod === 'bank_transfer' ? 'border-green-600 bg-green-50' : 'border-gray-200'}`}>
          <span className="block text-2xl mb-1">🏦</span>
          <span className="font-semibold">Bank transfer</span>
        </button>
        <button type="button" onClick={() => setSelectedMethod('telebirr')}
          className={`border-2 rounded-xl p-4 text-left ${selectedMethod === 'telebirr' ? 'border-green-600 bg-green-50' : 'border-gray-200'}`}>
          <span className="block text-2xl mb-1">📱</span>
          <span className="font-semibold">TeleBirr</span>
        </button>
      </div>

      {selectedMethod === 'bank_transfer' ? (
        <div className="rounded-xl bg-gray-50 p-4 space-y-2">
          <p className="text-sm text-gray-500">Commercial Bank of Ethiopia</p>
          <p className="font-semibold">Account name: Negassa Hundessa</p>
          <p className="font-mono text-lg font-bold">1000601091686</p>
        </div>
      ) : (
        <div className="rounded-xl bg-gray-50 p-4 space-y-2">
          <p className="text-sm text-gray-500">TeleBirr</p>
          <p className="font-mono text-lg font-bold">0913277922</p>
          <p className="font-semibold">Account name: Negassa Hundessa</p>
        </div>
      )}

      <p className="text-sm text-gray-600 mt-4">
        After paying, upload a screenshot of the completed payment in the program checkout. A transaction reference is not required.
      </p>
      <button type="button" onClick={onClose} className="w-full mt-5 bg-gray-800 text-white py-3 rounded-xl font-semibold">
        Close
      </button>
    </div>
  );
}
