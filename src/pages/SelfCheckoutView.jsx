import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { ShoppingCart, X, Plus, Minus, Camera, Smartphone, ShoppingBag, ArrowLeft, Maximize2, Minimize2 } from "lucide-react";
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import { getCartUnitPrice } from '../utils/pos/calculations';
import { availableUnits, reviewCart, scannedProduct } from '../utils/pos/selfCheckout';

export default function SelfCheckoutView({ products, appConfigRows = [], inventoryError, onHandoff }) {
  const [rows, setRows] = useState([]);
  const {cart, bill, error} = useMemo(() => reviewCart(rows, products, appConfigRows), [rows, products, appConfigRows]);
  const blocked = inventoryError || error;
  const [showScanner, setShowScanner] = useState(false);
  const [ScannerComponent, setScannerComponent] = useState(null);
  const [showBarcodeInput, setShowBarcodeInput] = useState('');
  const [currentStep, setCurrentStep] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const barcodeInputRef = useRef(null);

  // Full screen toggle
  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(err => {
        console.error('Error entering fullscreen:', err);
      });
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  }, []);

  // Listen for fullscreen changes
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Auto-focus barcode input on mount and when on step 1
  useEffect(() => {
    if (currentStep === 1) {
      const timer = setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [currentStep]);

  const updateQty = (id, quantity) => {
    if (quantity > availableUnits(cart.find(row => row.id === id))) return toast.error('Not enough stock.');
    setRows(prev => prev.map(row => row.id === id ? {...row, quantity} : row).filter(row => row.quantity > 0));
  };
  const removeFromCart = id => updateQty(id, 0);
  const scanning = useRef(false);
  const scan = code => {
    try {
      const product = scannedProduct(products, code);
      const limit = availableUnits(product);
      if (cart.some(row => row.id === product.id && row.quantity >= limit)) throw new Error('Not enough stock.');
      setRows(prev => prev.some(row => row.id === product.id)
        ? prev.map(row => row.id === product.id ? {...row, quantity: Math.min(limit, row.quantity + 1)} : row)
        : [...prev, {id: product.id, name: product.itname || product.name, quantity: 1}]);
      setShowBarcodeInput('');
    } catch (err) {
      toast.error(err.message);
    }
  };
  const handleBarcodeKeyDown = event => {
    if (event.key === 'Enter' && !event.repeat) scan(event.currentTarget.value);
  };
  const handleCameraScan = codes => {
    if (!codes?.length || scanning.current) return;
    scanning.current = true;
    setShowScanner(false);
    scan(codes[0].rawValue);
  };

  // Load Scanner component dynamically when needed
  useEffect(() => {
    if (showScanner && !ScannerComponent) {
      import('@yudiel/react-qr-scanner').then(module => {
        setScannerComponent(() => module.Scanner);
      });
    }
  }, [showScanner, ScannerComponent]);

  const clearCart = () => {
    if (window.confirm('Clear all items?')) setRows([]);
  };
  const reset = () => setCurrentStep(1);

  return (
    <div className="h-full flex flex-col bg-gradient-to-br from-indigo-50 to-purple-50 p-4 md:p-8">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-2xl flex items-center justify-center text-white shadow-lg">
            <Smartphone size={24} />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-black text-slate-800">Self Checkout</h1>
            <p className="text-xs md:text-sm text-slate-500 font-bold">Scan items yourself!</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {currentStep !== 1 && (
            <button 
              onClick={reset}
              className="flex items-center gap-2 px-4 py-2 bg-white rounded-xl text-slate-700 hover:bg-slate-100 transition-all font-bold text-xs"
            >
              <ArrowLeft size={16} />
              Back
            </button>
          )}
          <button
            onClick={toggleFullscreen}
            className="flex items-center justify-center w-10 h-10 bg-white rounded-xl text-slate-700 hover:bg-slate-100 transition-all shadow-sm"
            title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
          >
            {isFullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
          </button>
        </div>
      </div>

      {currentStep === 1 && (
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-3xl shadow-xl border border-slate-200 p-6 flex flex-col">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <ShoppingBag className="text-indigo-600" size={24} />
                <h2 className="text-lg font-black text-slate-800">Your Cart</h2>
              </div>
              <div className="flex items-center gap-2">
                <span className="bg-indigo-100 text-indigo-700 px-3 py-1 rounded-full text-xs font-bold">
                  {cart.length} items
                </span>
                {cart.length > 0 && (
                  <button
                    onClick={clearCart}
                    className="px-3 py-1 bg-red-100 text-red-700 rounded-full text-xs font-bold hover:bg-red-200 transition-all"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-2 overflow-y-auto flex-1 max-h-96">
              {cart.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-slate-400 gap-4">
                  <ShoppingCart size={64} strokeWidth={1} />
                  <p className="font-black text-sm">Cart is empty</p>
                  <p className="text-xs">Start by scanning a product</p>
                </div>
              ) : (
                cart.map((item, idx) => (
                  <motion.div
                    key={`${item.id}-${idx}`}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="flex items-center gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-200"
                  >
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <h3 className="font-black text-slate-800">{item.itname || item.name}</h3>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => updateQty(item.id, item.quantity - 1)}
                            className="w-8 h-8 flex items-center justify-center bg-white border border-slate-300 rounded-full text-slate-700 font-black hover:bg-slate-100 transition-all"
                          >
                            <Minus size={14} />
                          </button>
                          <span className="w-8 text-center font-black text-slate-800">{item.quantity}</span>
                          <button
                            onClick={() => updateQty(item.id, item.quantity + 1)}
                            className="w-8 h-8 flex items-center justify-center bg-white border border-slate-300 rounded-full text-slate-700 font-black hover:bg-slate-100 transition-all"
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between mt-2">
                        <p className="text-xs text-slate-500 font-bold">₹{(getCartUnitPrice(item) ?? 0).toFixed(2)} each</p>
                        <div className="flex items-center gap-2">
                          <p className="font-black text-slate-800 text-lg">₹{((getCartUnitPrice(item) ?? 0) * item.quantity).toFixed(2)}</p>
                          <button
                            onClick={() => removeFromCart(item.id)}
                            className="p-1 text-red-500 hover:bg-red-50 rounded-full"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-1 space-y-6">
            <div className="bg-white rounded-3xl shadow-xl border border-slate-200 p-6">
              <h3 className="font-black text-slate-800 mb-4">Scan Products</h3>
              <div className="flex gap-3">
                <input
                  ref={barcodeInputRef}
                  type="text"
                  value={showBarcodeInput}
                  onChange={(e) => setShowBarcodeInput(e.target.value)}
                  onKeyDown={handleBarcodeKeyDown}
                  placeholder="Enter barcode"
                  className="min-w-0 flex-1 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 outline-none font-bold text-slate-800"
                  autoFocus
                />
                <button
                  onClick={() => { scanning.current = false; setShowScanner(true); }}
                  className="px-4 py-3 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-all font-bold flex items-center gap-2"
                >
                  <Camera size={18} />
                </button>
              </div>
            </div>

            <div className="bg-white rounded-3xl shadow-xl border border-slate-200 p-6">
              <div className="space-y-3">
                <div className="flex justify-between text-sm font-bold text-slate-600">
                  <span>Subtotal</span>
                  <span>₹{bill.subTotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-slate-600">
                  <span>Included GST</span>
                  <span>{blocked ? '—' : '₹' + (bill.totalGst ?? 0).toFixed(2)}</span>
                </div>
                <div className="h-px bg-slate-200" />
                <div className="flex justify-between text-xl font-black text-slate-800">
                  <span>Total</span>
                  <span className="text-indigo-600">{blocked ? '—' : '₹' + bill.finalTotal.toFixed(2)}</span>
                </div>
              </div>
              {blocked && <p role="alert" className="text-red-700">{blocked}</p>}
              <button
                onClick={() => setCurrentStep(2)}
                disabled={cart.length === 0 || Boolean(blocked)}
                className="w-full mt-6 bg-gradient-to-r from-indigo-600 to-purple-600 text-white py-4 rounded-2xl font-black text-lg hover:from-indigo-700 hover:to-purple-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Review unpaid cart
              </button>
            </div>
          </div>
        </div>
      )}

      {currentStep === 2 && (
        <section className="mx-auto max-w-xl overflow-auto rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="text-xl font-bold">Unpaid · Payment at counter</h2>
          <p className="my-3">Show this list to the cashier. Prices and offers are confirmed at the register.</p>
          {cart.map(item => <p key={item.id}>{item.itname || item.name} × {item.quantity} · {item.barcode}</p>)}
          {blocked ? <p role="alert">{blocked}</p> : <p className="my-4 font-bold">Estimate ₹{bill.finalTotal.toFixed(2)}</p>}
          {onHandoff && <button disabled={Boolean(blocked)} onClick={() => onHandoff(cart)}
            className="rounded-lg bg-indigo-700 p-3 text-white disabled:opacity-50">Review in staff POS</button>}
        </section>
      )}

      <AnimatePresence>
        {showScanner && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full mx-4 overflow-hidden"
            >
              <div className="p-6 border-b border-slate-200 flex items-center justify-between">
                <h3 className="font-black text-slate-800">Scan Product</h3>
                <button onClick={() => setShowScanner(false)} className="p-2 hover:bg-slate-100 rounded-full">
                  <X size={20} />
                </button>
              </div>
              <div className="relative aspect-video bg-slate-100">
                {ScannerComponent && (
                  <ScannerComponent
                    onScan={handleCameraScan}
                    onError={(err) => console.error(err)}
                    constraints={{ facingMode: 'environment' }}
                  />
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
