import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useAudioPlayer } from 'expo-audio';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Image,
  ImageBackground,
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  Vibration,
} from 'react-native';

import { menuItems as fallbackMenuItems } from './src/data/menu';
import {
  fetchMenuItems,
  fetchOrders,
  getMenuCategories,
  createAdminProduct,
  cancelClientOrder,
  deleteAdminProduct,
  loginClient,
  logoutClient,
  registerClient,
  saveOrder,
  updateAdminProduct,
  updateCashierOrderStatus,
} from './src/services/mysqlApi';
import { extractTableNumber, formatCurrency } from './src/utils/table';

const cafeBackground =
  'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1100&q=85';
const rememberedAccountKey = 'projetMenu.rememberedEmail';
const darkModeKey = 'projetMenu.darkMode';

const qrPattern = [
  1, 1, 1, 0, 1, 0, 0, 1, 1, 0,
  1, 0, 1, 1, 0, 1, 1, 0, 1, 1,
  1, 1, 1, 0, 0, 1, 0, 1, 0, 0,
  0, 1, 0, 1, 1, 0, 1, 0, 1, 1,
  1, 0, 1, 0, 1, 1, 0, 1, 0, 1,
  0, 1, 1, 1, 0, 0, 1, 1, 0, 1,
  1, 0, 0, 1, 1, 1, 0, 0, 1, 0,
  1, 1, 0, 0, 1, 0, 1, 1, 1, 1,
  0, 1, 1, 0, 0, 1, 1, 0, 1, 0,
  1, 0, 1, 1, 1, 0, 0, 1, 0, 1,
];

const exampleOrders = [
  {
    id: 'EXEMPLE-001',
    localOrderId: 'CMD-EXEMPLE-001',
    table: 5,
    total: 17,
    status: 'preparing',
    createdAt: '12:30',
    createdAtSort: 2,
    source: 'example',
    items: [
      { id: 'cappuccino', name: 'Cappuccino', category: 'Cafés', price: 7, quantity: 1, lineTotal: 7 },
      { id: 'gaufre-fruits', name: 'Gaufre aux Fruits', category: 'Desserts', price: 10, quantity: 1, lineTotal: 10 },
    ],
  },
  {
    id: 'EXEMPLE-002',
    localOrderId: 'CMD-EXEMPLE-002',
    table: 5,
    total: 22,
    status: 'ready',
    createdAt: '12:15',
    createdAtSort: 1,
    source: 'example',
    items: [
      { id: 'burger-maison', name: 'Burger Maison', category: 'Plats', price: 16, quantity: 1, lineTotal: 16 },
      { id: 'jus-orange', name: "Jus d'Orange Frais", category: 'Boissons', price: 6, quantity: 1, lineTotal: 6 },
    ],
  },
];

export default function App() {
  const readySound = useAudioPlayer(require('./assets/sounds/order-ready.wav'));
  const notifiedReadyOrders = useRef(new Set());
  const readyTrackingInitialized = useRef(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [auth, setAuth] = useState(null);
  const [activeScreen, setActiveScreen] = useState('scan');
  const [tableNumber, setTableNumber] = useState(5);
  const [hasScanned, setHasScanned] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('Tous');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState({ espresso: 2, croissant: 1 });
  const [lastOrder, setLastOrder] = useState(null);
  const [savedOrders, setSavedOrders] = useState(exampleOrders);
  const [menuItems, setMenuItems] = useState(fallbackMenuItems);
  const [menuSource, setMenuSource] = useState('local');
  const [menuMessage, setMenuMessage] = useState('');
  const [isMenuLoading, setIsMenuLoading] = useState(false);
  const [ordersMessage, setOrdersMessage] = useState('');
  const [isOrdersLoading, setIsOrdersLoading] = useState(false);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [promoCode, setPromoCode] = useState('');
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(darkModeKey).then((value) => setDarkMode(value === 'true')).catch(() => {});
  }, []);

  const toggleDarkMode = async () => {
    const next = !darkMode;
    setDarkMode(next);
    await AsyncStorage.setItem(darkModeKey, String(next));
  };

  const activateCamera = async () => {
    try {
      if (permission?.granted) return;

      if (permission && permission.canAskAgain === false) {
        Alert.alert(
          'Caméra désactivée',
          "Autorisez la caméra dans les réglages du téléphone pour scanner le QR code.",
          [
            { text: 'Annuler', style: 'cancel' },
            { text: 'Ouvrir les réglages', onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }

      const result = await requestPermission();
      if (!result.granted && result.canAskAgain === false) {
        Alert.alert(
          'Permission refusée',
          "La caméra doit être autorisée dans les réglages du téléphone.",
          [
            { text: 'Plus tard', style: 'cancel' },
            { text: 'Ouvrir les réglages', onPress: () => Linking.openSettings() },
          ],
        );
      }
    } catch (error) {
      Alert.alert('Caméra indisponible', error.message || "Impossible d'activer la caméra.");
    }
  };

  const refreshSavedOrders = async () => {
    setIsOrdersLoading(true);
    const result = await fetchOrders(auth?.token);
    if (result.source === 'mysql') {
      const readyOrders = result.orders.filter((order) => order.status === 'ready');

      if (readyTrackingInitialized.current) {
        for (const order of readyOrders) {
          if (!notifiedReadyOrders.current.has(order.id)) {
            notifiedReadyOrders.current.add(order.id);
            Vibration.vibrate([0, 500, 200, 500]);
            try {
              await readySound.seekTo(0);
              readySound.play();
            } catch {
              // La vibration et le message restent disponibles si le son échoue.
            }
            Alert.alert(
              '🎉 Votre commande est prête !',
              `Commande ${order.localOrderId || order.id} — Table ${order.table}\nVeuillez la récupérer à la caisse.`,
              [{ text: 'Voir ma commande', onPress: () => setActiveScreen('order') }],
            );
          }
        }
      } else {
        readyOrders.forEach((order) => notifiedReadyOrders.current.add(order.id));
        readyTrackingInitialized.current = true;
      }

      setSavedOrders([
        ...result.orders,
        ...exampleOrders.filter((example) => !result.orders.some((order) => order.id === example.id)),
      ]);
    }
    setOrdersMessage('');
    setIsOrdersLoading(false);
    return result;
  };

  useEffect(() => {
    if (auth?.user?.role !== 'client') return undefined;
    const timer = setInterval(refreshSavedOrders, 5000);
    return () => clearInterval(timer);
  }, [auth?.user?.role]);

  useEffect(() => {
    let isMounted = true;

    async function loadMenu() {
      setIsMenuLoading(true);
      const result = await fetchMenuItems();

      if (!isMounted) {
        return;
      }

      setMenuItems(result.items);
      setMenuSource(result.source);
      setMenuMessage(result.message);
      setIsMenuLoading(false);
    }

    loadMenu();
    refreshSavedOrders();

    return () => {
      isMounted = false;
    };
  }, []);

  const cartItems = useMemo(
    () =>
      Object.entries(cart)
        .map(([id, quantity]) => {
          const item = menuItems.find((menuItem) => menuItem.id === id);
          return item ? { ...item, quantity } : null;
        })
        .filter(Boolean),
    [cart, menuItems],
  );

  const cartCount = cartItems.reduce((total, item) => total + item.quantity, 0);
  const subtotal = cartItems.reduce((total, item) => total + item.price * item.quantity, 0);
  const promoIsValid = promoCode.trim().toUpperCase() === 'BIENVENUE10';
  const discount = promoIsValid ? Math.round(subtotal * 10) / 100 : 0;
  const orderTotal = subtotal - discount;
  const menuCategories = useMemo(() => getMenuCategories(menuItems), [menuItems]);
  const tableOrders = useMemo(
    () => savedOrders.filter((order) => Number(order.table) === Number(tableNumber)),
    [savedOrders, tableNumber],
  );
  const ordersCount = tableOrders.length;

  const filteredItems = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();

    return menuItems.filter((item) => {
      const inCategory = selectedCategory === 'Tous' || item.category === selectedCategory;
      const matchesSearch =
        !normalizedSearch ||
        item.name.toLowerCase().includes(normalizedSearch) ||
        item.description.toLowerCase().includes(normalizedSearch);

      return inCategory && matchesSearch;
    });
  }, [menuItems, search, selectedCategory]);

  const addToCart = (itemId) => {
    setCart((current) => ({
      ...current,
      [itemId]: (current[itemId] ?? 0) + 1,
    }));
  };

  const decrementCartItem = (itemId) => {
    setCart((current) => {
      const nextQuantity = (current[itemId] ?? 0) - 1;
      if (nextQuantity <= 0) {
        const { [itemId]: _removed, ...rest } = current;
        return rest;
      }

      return { ...current, [itemId]: nextQuantity };
    });
  };

  const clearCart = () => {
    setCart({});
  };

  const openMenuForTable = (payload = 'table=5') => {
    setTableNumber(extractTableNumber(payload));
    setHasScanned(true);
    setActiveScreen('menu');
  };

  const handleBarcodeScanned = ({ data }) => {
    if (hasScanned) {
      return;
    }

    openMenuForTable(data);
  };

  const placeOrder = async () => {
    if (!cartItems.length || isSubmittingOrder) {
      return;
    }

    setIsSubmittingOrder(true);

    const order = {
      id: `CMD-${Date.now().toString().slice(-5)}`,
      table: tableNumber,
      items: cartItems,
      subtotal,
      discount,
      total: orderTotal,
      paymentMethod,
      promoCode: promoIsValid ? 'BIENVENUE10' : '',
      createdAt: new Date().toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };

    try {
      const savedOrder = await saveOrder(order, auth.token);
      const completedOrder = {
        ...order,
        id: savedOrder.source === 'mysql' ? savedOrder.id : order.id,
        localOrderId: order.id,
        source: savedOrder.source,
        createdAtSort: Date.now(),
      };

      setLastOrder(completedOrder);

      if (savedOrder.source === 'mysql') {
        setSavedOrders((currentOrders) => mergeSavedOrder(completedOrder, currentOrders));
        const refreshedOrders = await refreshSavedOrders();

        if (refreshedOrders.source !== 'mysql') {
          setSavedOrders((currentOrders) => mergeSavedOrder(completedOrder, currentOrders));
        }
      }

      clearCart();
      setActiveScreen('order');
    } catch (error) {
      const completedOrder = {
        ...order,
        localOrderId: order.id,
        source: 'local',
        syncError: error.message,
        createdAtSort: Date.now(),
      };

      setLastOrder(completedOrder);
      setSavedOrders((currentOrders) => mergeSavedOrder(completedOrder, currentOrders));
      clearCart();
      setActiveScreen('order');
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const sharedProps = {
    tableNumber,
    cartCount,
    ordersCount,
    activeScreen,
    setActiveScreen,
    darkMode,
    toggleDarkMode,
  };

  const cancelOrder = async (order) => {
    await cancelClientOrder(auth.token, order.id);
    setLastOrder((current) => current?.id === order.id ? { ...current, status: 'cancelled' } : current);
    await refreshSavedOrders();
  };

  if (!auth) {
    return (
      <SafeAreaView style={[styles.appShell, darkMode && styles.darkShell]}>
        <StatusBar style={darkMode ? 'light' : 'dark'} />
        <AuthScreen onAuthenticated={setAuth} darkMode={darkMode} />
        <ThemeToggle darkMode={darkMode} onPress={toggleDarkMode} />
      </SafeAreaView>
    );
  }

  if (auth.user.role === 'admin') {
    return (
      <SafeAreaView style={[styles.appShell, darkMode && styles.darkShell]}>
        <StatusBar style={darkMode ? 'light' : 'dark'} />
        <AdminScreen
          token={auth.token}
          onLogout={async () => {
            try {
              await logoutClient(auth.token);
            } finally {
              setAuth(null);
            }
          }}
          darkMode={darkMode}
        />
        <ThemeToggle darkMode={darkMode} onPress={toggleDarkMode} />
      </SafeAreaView>
    );
  }

  if (auth.user.role === 'cashier') {
    return (
      <SafeAreaView style={[styles.appShell, darkMode && styles.darkShell]}>
        <StatusBar style={darkMode ? 'light' : 'dark'} />
        <CashierScreen token={auth.token} darkMode={darkMode} onLogout={async () => { try { await logoutClient(auth.token); } finally { setAuth(null); } }} />
        <ThemeToggle darkMode={darkMode} onPress={toggleDarkMode} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.appShell, darkMode && styles.darkShell]}>
      <StatusBar style={activeScreen === 'scan' || darkMode ? 'light' : 'dark'} />

      {activeScreen === 'scan' && (
        <ScanScreen
          permission={permission}
          requestPermission={activateCamera}
          hasScanned={hasScanned}
          onScan={handleBarcodeScanned}
          user={auth.user}
          onLogout={async () => {
            try {
              await logoutClient(auth.token);
            } finally {
              setAuth(null);
            }
          }}
          darkMode={darkMode}
        />
      )}
      {activeScreen === 'menu' && (
        <MenuScreen
          {...sharedProps}
          selectedCategory={selectedCategory}
          setSelectedCategory={setSelectedCategory}
          categories={menuCategories}
          search={search}
          setSearch={setSearch}
          filteredItems={filteredItems}
          isMenuLoading={isMenuLoading}
          menuSource={menuSource}
          menuMessage={menuMessage}
          cart={cart}
          addToCart={addToCart}
          resetScan={() => {
            setHasScanned(false);
            setActiveScreen('scan');
          }}
        />
      )}

      {activeScreen === 'cart' && (
        <CartScreen
          {...sharedProps}
          cartItems={cartItems}
          subtotal={subtotal}
          discount={discount}
          orderTotal={orderTotal}
          promoCode={promoCode}
          setPromoCode={setPromoCode}
          paymentMethod={paymentMethod}
          setPaymentMethod={setPaymentMethod}
          addToCart={addToCart}
          decrementCartItem={decrementCartItem}
          clearCart={clearCart}
          placeOrder={placeOrder}
          isSubmittingOrder={isSubmittingOrder}
        />
      )}

      {activeScreen === 'order' && (
        <OrderScreen
          {...sharedProps}
          lastOrder={lastOrder}
          savedOrders={tableOrders}
          isOrdersLoading={isOrdersLoading}
          ordersMessage={ordersMessage}
          refreshOrders={refreshSavedOrders}
          cancelOrder={cancelOrder}
          scanAgain={() => {
            setHasScanned(false);
            setLastOrder(null);
            setActiveScreen('scan');
          }}
        />
      )}
    </SafeAreaView>
  );
}

function mergeSavedOrder(order, orders) {
  const orderKey = order.id || order.localOrderId;

  return [
    order,
    ...orders.filter((currentOrder) => (currentOrder.id || currentOrder.localOrderId) !== orderKey),
  ];
}

function AuthScreen({ onAuthenticated, darkMode }) {
  const [mode, setMode] = useState('login');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [rememberAccount, setRememberAccount] = useState(false);
  const isRegister = mode === 'register';

  useEffect(() => {
    async function loadRememberedEmail() {
      try {
        const saved = await AsyncStorage.getItem(rememberedAccountKey);
        if (!saved) return;
        const value = JSON.parse(saved);
        const savedEmail = String(value.email || value.user?.email || '').trim();
        if (savedEmail) {
          setEmail(savedEmail);
          setRememberAccount(true);
        }
      } catch {
        await AsyncStorage.removeItem(rememberedAccountKey);
      }
    }
    loadRememberedEmail();
  }, []);

  const submit = async () => {
    if (isRegister && password !== confirmPassword) {
      setMessage('Les mots de passe ne correspondent pas.');
      return;
    }

    setSubmitting(true);
    setMessage('');
    try {
      const result = isRegister
        ? await registerClient({ fullName, phone, email, password })
        : await loginClient({ email, password });
      if (rememberAccount) {
        await AsyncStorage.setItem(rememberedAccountKey, JSON.stringify({ email: email.trim().toLowerCase() }));
      } else {
        await AsyncStorage.removeItem(rememberedAccountKey);
      }
      onAuthenticated(result);
    } catch (error) {
      setMessage(error.message || 'Impossible de se connecter.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.authScreen, darkMode && styles.darkScreen]} keyboardShouldPersistTaps="handled">
      <View style={styles.authLogo}>
        <Ionicons name="cafe" size={32} color="#fff" />
      </View>
      <Text style={[styles.authTitle, darkMode && styles.darkText]}>{isRegister ? 'Créer un compte' : 'Bienvenue'}</Text>
      <Text style={[styles.authSubtitle, darkMode && styles.darkMutedText]}>
        {isRegister ? 'Inscrivez-vous pour accéder au menu.' : 'Connectez-vous à votre compte client.'}
      </Text>

      <View style={[styles.authCard, darkMode && styles.darkCard]}>
        {isRegister && (
          <>
            <AuthInput icon="person-outline" placeholder="Nom et prénom" value={fullName} onChangeText={setFullName} />
            <AuthInput icon="call-outline" placeholder="Téléphone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          </>
        )}
        <AuthInput icon="mail-outline" placeholder="Adresse e-mail" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
        <AuthInput icon="lock-closed-outline" placeholder="Mot de passe" value={password} onChangeText={setPassword} secureTextEntry />
        {isRegister && (
          <AuthInput icon="shield-checkmark-outline" placeholder="Confirmer le mot de passe" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry />
        )}

        <Pressable style={styles.rememberRow} onPress={() => setRememberAccount((current) => !current)}>
          <View style={[styles.radioOuter, rememberAccount && styles.radioOuterSelected]}>
            {rememberAccount && <View style={styles.radioInner} />}
          </View>
          <Text style={styles.rememberText}>Mémoriser mon compte</Text>
        </Pressable>

        {!!message && <Text style={styles.authError}>{message}</Text>}
        <Pressable style={[styles.authButton, submitting && styles.disabledButton]} onPress={submit} disabled={submitting}>
          <Text style={styles.authButtonText}>{submitting ? 'Veuillez patienter...' : isRegister ? "S'inscrire" : 'Se connecter'}</Text>
        </Pressable>
        <Pressable onPress={() => { setMode(isRegister ? 'login' : 'register'); setMessage(''); }}>
          <Text style={styles.authSwitch}>{isRegister ? 'Déjà un compte ? Se connecter' : 'Pas encore de compte ? Créer un compte'}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function AuthInput({ icon, ...props }) {
  return (
    <View style={styles.authInputWrap}>
      <Ionicons name={icon} size={20} color="#8b7770" />
      <TextInput {...props} style={styles.authInput} placeholderTextColor="#a89c97" />
    </View>
  );
}

const emptyProduct = { name: '', category: '', description: '', price: '', image: '', available: true };

function CashierScreen({ token, onLogout, darkMode }) {
  const [orders, setOrders] = useState([]);
  const [message, setMessage] = useState('');

  const loadOrders = async () => {
    const result = await fetchOrders(token);
    if (result.source === 'mysql') setOrders(result.orders);
  };

  useEffect(() => {
    loadOrders();
    const timer = setInterval(loadOrders, 5000);
    return () => clearInterval(timer);
  }, []);

  const changeStatus = async (order, status) => {
    try {
      const result = await updateCashierOrderStatus(token, order.id, status);
      setMessage(result.message || (status === 'ready' && result.emailSent ? 'Commande prête : e-mail envoyé au client.' : 'Statut mis à jour.'));
      await loadOrders();
    } catch (error) {
      setMessage(error.message || 'Mise à jour impossible.');
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.adminScreen, darkMode && styles.darkScreen]}>
      <View style={styles.adminHeader}>
        <View><Text style={styles.adminTitle}>Interface caisse</Text><Text style={styles.adminSubtitle}>Commandes actualisées automatiquement</Text></View>
        <Pressable style={styles.adminLogout} onPress={onLogout}><Ionicons name="log-out-outline" size={21} color="#7b463d" /></Pressable>
      </View>
      {!!message && <Text style={styles.cashierMessage}>{message}</Text>}
      {orders.length === 0 && <Text style={styles.emptyText}>Aucune commande.</Text>}
      {orders.map((order) => (
        <View key={order.id} style={styles.cashierCard}>
          <View style={styles.cashierOrderHeader}>
            <View><Text style={styles.adminProductName}>Commande {order.localOrderId || order.id}</Text><Text style={styles.adminProductMeta}>Table {order.table} · {order.createdAt}</Text></View>
            <Text style={styles.cashierTotal}>{formatCurrency(order.total)}</Text>
          </View>
          {order.items.map((item) => <Text key={`${order.id}-${item.id}`} style={styles.cashierItem}>{item.quantity} × {item.name}</Text>)}
          <Text style={styles.cashierStatus}>Statut : {cashierStatusLabel(order.status)}</Text>
          <View style={styles.cashierActions}>
            <CashierButton label="Préparation" icon="restaurant-outline" onPress={() => changeStatus(order, 'preparing')} />
            <CashierButton label="Prête + e-mail" icon="mail-outline" onPress={() => changeStatus(order, 'ready')} highlight />
            <CashierButton label="Payée" icon="checkmark-circle-outline" onPress={() => changeStatus(order, 'paid')} />
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

function CashierButton({ label, icon, onPress, highlight }) {
  return <Pressable style={[styles.cashierButton, highlight && styles.cashierButtonHighlight]} onPress={onPress}><Ionicons name={icon} size={17} color={highlight ? '#fff' : '#7b463d'} /><Text style={[styles.cashierButtonText, highlight && styles.cashierButtonTextHighlight]}>{label}</Text></Pressable>;
}

function cashierStatusLabel(status) {
  return { pending: 'En attente', preparing: 'En préparation', ready: 'Prête', served: 'Servie', paid: 'Payée', cancelled: 'Annulée' }[status] || status;
}

function AdminScreen({ token, onLogout, darkMode }) {
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState(emptyProduct);
  const [editingId, setEditingId] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const loadProducts = async () => {
    const result = await fetchMenuItems();
    setProducts(result.items);
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const updateField = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const resetForm = () => { setForm(emptyProduct); setEditingId(''); setMessage(''); };

  const submitProduct = async () => {
    setSaving(true);
    setMessage('');
    try {
      const payload = { ...form, price: Number(form.price) };
      if (editingId) await updateAdminProduct(token, editingId, payload);
      else await createAdminProduct(token, payload);
      await loadProducts();
      resetForm();
      setMessage(editingId ? 'Produit modifié.' : 'Produit ajouté.');
    } catch (error) {
      setMessage(error.message || 'Impossible de sauvegarder le produit.');
    } finally {
      setSaving(false);
    }
  };

  const editProduct = (product) => {
    setEditingId(product.id);
    setForm({ ...product, price: String(product.price) });
    setMessage('');
  };

  const removeProduct = async (id) => {
    try {
      await deleteAdminProduct(token, id);
      await loadProducts();
      if (editingId === id) resetForm();
    } catch (error) {
      setMessage(error.message || 'Suppression impossible.');
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.adminScreen, darkMode && styles.darkScreen]} keyboardShouldPersistTaps="handled">
      <View style={styles.adminHeader}>
        <View>
          <Text style={styles.adminTitle}>Administration</Text>
          <Text style={styles.adminSubtitle}>Gestion des produits</Text>
        </View>
        <Pressable style={styles.adminLogout} onPress={onLogout}>
          <Ionicons name="log-out-outline" size={21} color="#7b463d" />
        </Pressable>
      </View>

      <View style={styles.adminForm}>
        <Text style={styles.adminSectionTitle}>{editingId ? 'Modifier le produit' : 'Ajouter un produit'}</Text>
        <AuthInput icon="restaurant-outline" placeholder="Nom du produit" value={form.name} onChangeText={(value) => updateField('name', value)} />
        <AuthInput icon="grid-outline" placeholder="Catégorie" value={form.category} onChangeText={(value) => updateField('category', value)} />
        <AuthInput icon="cash-outline" placeholder="Prix en DT" value={form.price} onChangeText={(value) => updateField('price', value)} keyboardType="decimal-pad" />
        <AuthInput icon="image-outline" placeholder="Lien de la photo (https://...)" value={form.image} onChangeText={(value) => updateField('image', value)} autoCapitalize="none" />
        <TextInput
          style={styles.adminDescription}
          placeholder="Description du produit"
          placeholderTextColor="#a89c97"
          multiline
          value={form.description}
          onChangeText={(value) => updateField('description', value)}
        />
        {!!form.image && <Image source={{ uri: form.image }} style={styles.adminPreview} />}
        <Pressable style={styles.availabilityRow} onPress={() => updateField('available', !form.available)}>
          <Ionicons name={form.available ? 'checkbox' : 'square-outline'} size={24} color="#7b463d" />
          <Text style={styles.availabilityText}>Produit disponible</Text>
        </Pressable>
        {!!message && <Text style={styles.adminMessage}>{message}</Text>}
        <View style={styles.adminFormActions}>
          {editingId && <Pressable style={styles.adminCancelButton} onPress={resetForm}><Text style={styles.adminCancelText}>Annuler</Text></Pressable>}
          <Pressable style={[styles.authButton, styles.adminSaveButton, saving && styles.disabledButton]} onPress={submitProduct} disabled={saving}>
            <Text style={styles.authButtonText}>{saving ? 'Enregistrement...' : editingId ? 'Enregistrer' : 'Ajouter'}</Text>
          </Pressable>
        </View>
      </View>

      <Text style={styles.adminSectionTitle}>Produits ({products.length})</Text>
      {products.map((product) => (
        <View key={product.id} style={styles.adminProductCard}>
          <Image source={{ uri: product.image }} style={styles.adminProductImage} />
          <View style={styles.adminProductInfo}>
            <Text style={styles.adminProductName}>{product.name}</Text>
            <Text style={styles.adminProductMeta}>{product.category} · {formatCurrency(product.price)}</Text>
          </View>
          <Pressable style={styles.adminIconButton} onPress={() => editProduct(product)}><Ionicons name="create-outline" size={21} color="#7b463d" /></Pressable>
          <Pressable style={styles.adminIconButton} onPress={() => removeProduct(product.id)}><Ionicons name="trash-outline" size={21} color="#b33a3a" /></Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

function ScanScreen({ permission, requestPermission, hasScanned, onScan, user, onLogout }) {
  const cameraReady = permission?.granted;

  return (
    <View style={styles.scanScreen}>
      {cameraReady ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={hasScanned ? undefined : onScan}
        />
      ) : (
        <ImageBackground source={{ uri: cafeBackground }} style={StyleSheet.absoluteFill} />
      )}

      <View style={styles.scanShade} />

      <View style={styles.scanHeader}>
        <View style={styles.accountRow}>
          <Text style={styles.accountName}>Bonjour {user.fullName}</Text>
          <Pressable onPress={onLogout} style={styles.logoutButton}>
            <Ionicons name="log-out-outline" size={19} color="#fff" />
            <Text style={styles.logoutText}>Déconnexion</Text>
          </Pressable>
        </View>
        <Text style={styles.scanTitle}>Scanner le QR Code</Text>
        <Text style={styles.scanSubtitle}>Placez le QR code de votre table dans le cadre</Text>
      </View>

      <View style={styles.scanFrameWrap}>
        <View style={styles.cornerTopLeft} />
        <View style={styles.cornerTopRight} />
        <View style={styles.cornerBottomLeft} />
        <View style={styles.cornerBottomRight} />

        {!cameraReady && <QrTableCard />}
      </View>

      <View style={styles.scanActions}>
        {!permission?.granted && (
          <Pressable style={styles.secondaryScanButton} onPress={requestPermission}>
            <Ionicons name="camera-outline" size={20} color="#fff" />
            <Text style={styles.secondaryScanText}>Activer la caméra</Text>
          </Pressable>
        )}

      </View>
    </View>
  );
}

function QrTableCard() {
  return (
    <View style={styles.tableCard}>
      <View style={styles.brandBadge}>
        <Ionicons name="cafe" size={18} color="#7b463d" />
      </View>
      <Text style={styles.brandName}>CAFÉ DÉLICE</Text>
      <Text style={styles.tableLabel}>Table 5</Text>

      <View style={styles.fakeQr}>
        {qrPattern.map((cell, index) => (
          <View
            key={`${cell}-${index}`}
            style={[styles.qrCell, cell ? styles.qrCellDark : styles.qrCellLight]}
          />
        ))}
      </View>

      <Text style={styles.thanksText}>Merci !</Text>
    </View>
  );
}

function MenuScreen({
  tableNumber,
  cartCount,
  ordersCount,
  activeScreen,
  setActiveScreen,
  selectedCategory,
  setSelectedCategory,
  categories,
  search,
  setSearch,
  filteredItems,
  isMenuLoading,
  menuSource,
  menuMessage,
  cart,
  addToCart,
  resetScan,
  darkMode,
  toggleDarkMode,
}) {
  return (
    <View style={[styles.screen, darkMode && styles.darkScreen]}>
      <Header
        title="Menu"
        subtitle="Toutes les tables"
        leftIcon="menu-outline"
        onLeftPress={resetScan}
        rightIcon={darkMode ? 'sunny-outline' : 'moon-outline'}
        onRightPress={toggleDarkMode}
      />

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.menuContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={20} color="#9b928e" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Rechercher un produit"
            placeholderTextColor="#b4aaa5"
            style={styles.searchInput}
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryRow}
        >
          {categories.map((category) => {
            const selected = category === selectedCategory;

            return (
              <Pressable
                key={category}
                style={[styles.categoryPill, selected && styles.categoryPillActive]}
                onPress={() => setSelectedCategory(category)}
              >
                <Text style={[styles.categoryText, selected && styles.categoryTextActive]}>
                  {category}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.menuList}>
          {filteredItems.map((item) => (
            <MenuItemCard
              key={item.id}
              item={item}
              quantity={cart[item.id] ?? 0}
              onAdd={() => addToCart(item.id)}
              darkMode={darkMode}
            />
          ))}
        </View>
      </ScrollView>

      <BottomNav
        activeScreen={activeScreen}
        setActiveScreen={setActiveScreen}
        cartCount={cartCount}
        ordersCount={ordersCount}
      />
    </View>
  );
}

function MenuItemCard({ item, quantity, onAdd, darkMode }) {
  return (
    <View style={[styles.menuItem, darkMode && styles.darkCard]}>
      <Image source={{ uri: item.image }} style={styles.menuImage} />

      <View style={styles.menuInfo}>
        <View style={styles.itemTitleRow}>
          <Text style={styles.itemName} numberOfLines={1}>
            {item.name}
          </Text>
          {quantity > 0 && (
            <View style={styles.quantityBadge}>
              <Text style={styles.quantityBadgeText}>{quantity}</Text>
            </View>
          )}
        </View>
        <Text style={styles.itemDescription} numberOfLines={2}>
          {item.description}
        </Text>
        <Text style={styles.itemPrice}>{formatCurrency(item.price)}</Text>
      </View>

      <Pressable style={styles.addButton} onPress={onAdd} hitSlop={10}>
        <Ionicons name="add" size={24} color="#fff" />
      </Pressable>
    </View>
  );
}

function CartScreen({
  tableNumber,
  cartCount,
  ordersCount,
  activeScreen,
  setActiveScreen,
  cartItems,
  subtotal,
  discount,
  orderTotal,
  promoCode,
  setPromoCode,
  paymentMethod,
  setPaymentMethod,
  addToCart,
  decrementCartItem,
  clearCart,
  placeOrder,
  isSubmittingOrder,
  darkMode,
}) {
  const hasItems = cartItems.length > 0;

  return (
    <View style={[styles.screen, darkMode && styles.darkScreen]}>
      <Header
        title="Votre Panier"
        subtitle={`Table ${tableNumber}`}
        leftIcon="chevron-back"
        onLeftPress={() => setActiveScreen('menu')}
        rightIcon="trash-outline"
        onRightPress={clearCart}
        rightDisabled={!hasItems}
      />

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.cartContent}
        showsVerticalScrollIndicator={false}
      >
        {!hasItems && (
          <View style={styles.emptyState}>
            <Ionicons name="cart-outline" size={48} color="#b4aaa5" />
            <Text style={styles.emptyTitle}>Votre panier est vide</Text>
            <Text style={styles.emptyText}>Ajoutez des articles depuis le menu.</Text>
            <Pressable style={styles.emptyButton} onPress={() => setActiveScreen('menu')}>
              <Text style={styles.emptyButtonText}>Voir le menu</Text>
            </Pressable>
          </View>
        )}

        {cartItems.map((item) => (
          <CartItem
            key={item.id}
            item={item}
            onAdd={() => addToCart(item.id)}
            onRemove={() => decrementCartItem(item.id)}
            darkMode={darkMode}
          />
        ))}

        {hasItems && (
          <View style={[styles.summary, darkMode && styles.darkCard]}>
            <Text style={styles.checkoutTitle}>Mode de paiement</Text>
            <View style={styles.paymentOptions}>
              <PaymentOption label="Espèces" icon="cash-outline" selected={paymentMethod === 'cash'} onPress={() => setPaymentMethod('cash')} />
              <PaymentOption label="Carte" icon="card-outline" selected={paymentMethod === 'card'} onPress={() => setPaymentMethod('card')} />
            </View>
            <Text style={styles.checkoutTitle}>Code promotionnel</Text>
            <TextInput value={promoCode} onChangeText={setPromoCode} placeholder="Ex. BIENVENUE10" autoCapitalize="characters" style={styles.promoInput} />
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Sous-total</Text>
              <Text style={styles.summaryValue}>{formatCurrency(subtotal)}</Text>
            </View>
            {discount > 0 && <View style={styles.summaryRow}><Text style={styles.discountLabel}>Réduction</Text><Text style={styles.discountLabel}>-{formatCurrency(discount)}</Text></View>}
            <View style={styles.summaryDivider} />
            <View style={styles.summaryRow}>
              <Text style={styles.totalLabel}>Total</Text>
              <Text style={styles.totalValue}>{formatCurrency(orderTotal)}</Text>
            </View>

            <Pressable
              style={[styles.orderButton, isSubmittingOrder && styles.orderButtonDisabled]}
              onPress={placeOrder}
              disabled={isSubmittingOrder}
            >
              <Text style={styles.orderButtonText}>
                {isSubmittingOrder ? 'Envoi...' : 'Passer la commande'}
              </Text>
            </Pressable>
          </View>
        )}

      </ScrollView>

      <BottomNav
        activeScreen={activeScreen}
        setActiveScreen={setActiveScreen}
        cartCount={cartCount}
        ordersCount={ordersCount}
      />
    </View>
  );
}

function PaymentOption({ label, icon, selected, onPress }) {
  return <Pressable style={[styles.paymentOption, selected && styles.paymentOptionSelected]} onPress={onPress}><Ionicons name={icon} size={21} color={selected ? '#fff' : '#7b463d'} /><Text style={[styles.paymentOptionText, selected && styles.paymentOptionTextSelected]}>{label}</Text></Pressable>;
}

function CartItem({ item, onAdd, onRemove, darkMode }) {
  return (
    <View style={[styles.cartItem, darkMode && styles.darkCard]}>
      <Image source={{ uri: item.image }} style={styles.cartImage} />

      <View style={styles.cartInfo}>
        <Text style={styles.cartItemName} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={styles.cartItemUnit}>{formatCurrency(item.price)}</Text>

        <View style={styles.stepper}>
          <Pressable style={styles.stepperButton} onPress={onRemove} hitSlop={8}>
            <Ionicons name="remove" size={18} color="#5b312b" />
          </Pressable>
          <Text style={styles.stepperValue}>{item.quantity}</Text>
          <Pressable style={styles.stepperButton} onPress={onAdd} hitSlop={8}>
            <Ionicons name="add" size={18} color="#5b312b" />
          </Pressable>
        </View>
      </View>

      <Text style={styles.cartLineTotal}>{formatCurrency(item.price * item.quantity)}</Text>
    </View>
  );
}

function OrderScreen({
  tableNumber,
  cartCount,
  ordersCount,
  activeScreen,
  setActiveScreen,
  lastOrder,
  savedOrders,
  isOrdersLoading,
  ordersMessage,
  refreshOrders,
  cancelOrder,
  darkMode,
}) {
  const hasSavedOrders = savedOrders.length > 0;

  return (
    <View style={[styles.screen, darkMode && styles.darkScreen]}>
      <Header
        title="Commandes"
        subtitle={`Table ${tableNumber}`}
        leftIcon="chevron-back"
        onLeftPress={() => setActiveScreen('menu')}
        rightIcon="refresh-outline"
        onRightPress={refreshOrders}
        rightDisabled={isOrdersLoading}
      />

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.orderContent}
        showsVerticalScrollIndicator={false}
      >
        {lastOrder ? (
          <View style={styles.orderCard}>
            <View style={styles.successIcon}>
              <Ionicons name="checkmark" size={34} color="#fff" />
            </View>
            <Text style={styles.orderTitle}>Commande envoyée</Text>
            <Text style={styles.orderSubtitle}>
              {lastOrder.id} · {lastOrder.createdAt} · Table {lastOrder.table}
            </Text>

            {!!lastOrder.syncError && (
              <Text style={styles.syncErrorText}>
                API XAMPP MySQL indisponible, commande gardée localement.
              </Text>
            )}

            <View style={styles.statusPill}>
              <Ionicons name="time-outline" size={17} color="#5d6f5a" />
              <Text style={styles.statusText}>En préparation</Text>
            </View>

            <View style={styles.orderLines}>
              {lastOrder.items.map((item) => (
                <View style={styles.orderLine} key={item.id}>
                  <Text style={styles.orderLineName}>
                    {item.quantity}x {item.name}
                  </Text>
                  <Text style={styles.orderLinePrice}>
                    {formatCurrency(item.price * item.quantity)}
                  </Text>
                </View>
              ))}
            </View>

            <View style={styles.summaryDivider} />
            <View style={styles.summaryRow}>
              <Text style={styles.totalLabel}>Total</Text>
              <Text style={styles.totalValue}>{formatCurrency(lastOrder.total)}</Text>
            </View>
          </View>
        ) : hasSavedOrders ? null : (
          <View style={styles.emptyState}>
            <Ionicons name="receipt-outline" size={48} color="#b4aaa5" />
            <Text style={styles.emptyTitle}>Aucune commande</Text>
            <Text style={styles.emptyText}>Votre prochaine commande apparaîtra ici.</Text>
            <Pressable style={styles.emptyButton} onPress={() => setActiveScreen('menu')}>
              <Text style={styles.emptyButtonText}>Retour au menu</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.historyHeader}>
          <View>
            <Text style={styles.historyTitle}>Historique</Text>
            <Text style={styles.historyHint}>
              {ordersCount
                ? `${ordersCount} commande(s) sauvegardee(s)`
                : 'Commandes sauvegardees dans XAMPP MySQL'}
            </Text>
          </View>
          {isOrdersLoading && <Text style={styles.historyLoading}>Sync...</Text>}
        </View>

        {!!ordersMessage && (
          <View style={styles.ordersMessageRow}>
            <Ionicons name="cloud-offline-outline" size={17} color="#8f8580" />
            <Text style={styles.ordersMessageText}>{ordersMessage}</Text>
          </View>
        )}

        {hasSavedOrders && (
          <View style={styles.savedOrdersList}>
            {savedOrders.map((order) => (
              <SavedOrderCard key={order.id} order={order} onCancel={cancelOrder} darkMode={darkMode} />
            ))}
          </View>
        )}
      </ScrollView>

      <BottomNav
        activeScreen={activeScreen}
        setActiveScreen={setActiveScreen}
        cartCount={cartCount}
        ordersCount={ordersCount}
      />
    </View>
  );
}

function SavedOrderCard({ order, onCancel, darkMode }) {
  const canCancel = order.source !== 'example' && ['pending', 'preparing'].includes(order.status) && Date.now() - order.createdAtSort <= 300000;
  return (
    <View style={[styles.savedOrderCard, darkMode && styles.darkCard]}>
      <View style={styles.savedOrderTopRow}>
        <View style={styles.savedOrderTitleWrap}>
          <Text style={styles.savedOrderId} numberOfLines={1}>
            Table {order.table}
          </Text>
          <Text style={styles.savedOrderMeta}>{order.createdAt}</Text>
        </View>
        <Text style={styles.savedOrderTotal}>{formatCurrency(order.total)}</Text>
      </View>

      <View style={styles.savedOrderStatus}>
        <Ionicons name="time-outline" size={15} color="#5d6f5a" />
        <Text style={styles.savedOrderStatusText}>
          {cashierStatusLabel(order.status)}
        </Text>
      </View>
      <Text style={styles.savedOrderMeta}>Paiement : {order.paymentMethod === 'card' ? 'Carte' : 'Espèces'}</Text>
      {order.discount > 0 && <Text style={styles.discountLabel}>Réduction : -{formatCurrency(order.discount)}</Text>}
      {canCancel && <Pressable style={styles.cancelOrderButton} onPress={() => onCancel(order)}><Text style={styles.cancelOrderText}>Annuler la commande</Text></Pressable>}

      <View style={styles.savedOrderLines}>
        {order.items.map((item) => (
          <View style={styles.orderLine} key={`${order.id}-${item.id}`}>
            <Text style={styles.orderLineName}>
              {item.quantity}x {item.name}
            </Text>
            <Text style={styles.orderLinePrice}>
              {formatCurrency(item.lineTotal ?? item.price * item.quantity)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function Header({
  title,
  subtitle,
  leftIcon,
  rightIcon,
  badge,
  onLeftPress,
  onRightPress,
  rightDisabled,
}) {
  return (
    <View style={styles.header}>
      <Pressable style={styles.headerIconButton} onPress={onLeftPress} hitSlop={10}>
        <Ionicons name={leftIcon} size={25} color="#332925" />
      </Pressable>

      <View style={styles.headerTitleWrap}>
        <Text style={styles.headerTitle}>{title}</Text>
        <Text style={styles.headerSubtitle}>{subtitle}</Text>
      </View>

      <Pressable
        style={[styles.headerIconButton, rightDisabled && styles.disabledButton]}
        onPress={onRightPress}
        hitSlop={10}
        disabled={rightDisabled}
      >
        <Ionicons name={rightIcon} size={24} color={rightDisabled ? '#c8bfba' : '#332925'} />
        {!!badge && (
          <View style={styles.headerBadge}>
            <Text style={styles.headerBadgeText}>{badge}</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}

function ThemeToggle({ darkMode, onPress }) {
  return (
    <Pressable style={[styles.themeToggle, darkMode && styles.themeToggleDark]} onPress={onPress} accessibilityLabel={darkMode ? 'Activer le mode clair' : 'Activer le mode sombre'}>
      <Ionicons name={darkMode ? 'sunny-outline' : 'moon-outline'} size={22} color={darkMode ? '#241f1d' : '#fff'} />
    </Pressable>
  );
}

function BottomNav({ activeScreen, setActiveScreen, cartCount, ordersCount }) {
  const tabs = [
    { id: 'menu', label: 'Menu', icon: 'restaurant-outline' },
    { id: 'cart', label: 'Panier', icon: 'cart-outline', badge: cartCount },
    { id: 'order', label: 'Commandes', icon: 'receipt-outline', badge: ordersCount },
  ];

  return (
    <View style={styles.bottomNav}>
      {tabs.map((tab) => {
        const selected = activeScreen === tab.id;

        return (
          <Pressable
            key={tab.id}
            style={styles.navItem}
            onPress={() => setActiveScreen(tab.id)}
            hitSlop={8}
          >
            <View style={styles.navIconWrap}>
              <Ionicons name={tab.icon} size={22} color={selected ? '#7b463d' : '#9d9692'} />
              {!!tab.badge && (
                <View style={styles.navBadge}>
                  <Text style={styles.navBadgeText}>{tab.badge}</Text>
                </View>
              )}
            </View>
            <Text style={[styles.navLabel, selected && styles.navLabelActive]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  appShell: {
    flex: 1,
    backgroundColor: '#fffaf7',
  },
  darkShell: { backgroundColor: '#171412' },
  darkScreen: { backgroundColor: '#1f1b19' },
  darkCard: { backgroundColor: '#d8cbc4' },
  darkText: { color: '#fff8f4' },
  darkMutedText: { color: '#c9bbb4' },
  themeToggle: {
    position: 'absolute',
    right: 18,
    bottom: 88,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#332925',
    zIndex: 100,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  themeToggleDark: { backgroundColor: '#f2d8a7' },
  authScreen: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 40,
    backgroundColor: '#fff7f2',
  },
  authLogo: {
    width: 66,
    height: 66,
    borderRadius: 33,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#7b463d',
    marginBottom: 18,
  },
  authTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: '#332925',
    textAlign: 'center',
  },
  authSubtitle: {
    fontSize: 14,
    color: '#81736e',
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 24,
  },
  authCard: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    backgroundColor: '#fff',
    borderRadius: 22,
    padding: 20,
    shadowColor: '#5d342d',
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  authInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderColor: '#eaded8',
    borderRadius: 14,
    marginBottom: 12,
    backgroundColor: '#fffaf7',
  },
  authInput: {
    flex: 1,
    marginLeft: 10,
    color: '#332925',
    fontSize: 15,
  },
  authError: {
    color: '#b33a3a',
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 12,
    textAlign: 'center',
  },
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 7,
    marginBottom: 8,
  },
  radioOuter: {
    width: 21,
    height: 21,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#a89c97',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterSelected: {
    borderColor: '#7b463d',
  },
  radioInner: {
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: '#7b463d',
  },
  rememberText: {
    color: '#554944',
    fontSize: 14,
    fontWeight: '700',
    marginLeft: 9,
  },
  authButton: {
    minHeight: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#7b463d',
    marginTop: 2,
  },
  authButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
  },
  authSwitch: {
    color: '#7b463d',
    textAlign: 'center',
    fontWeight: '800',
    marginTop: 18,
  },
  sessionLoading: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionLoadingText: {
    color: '#665853',
    fontWeight: '700',
    marginTop: 12,
  },
  adminScreen: {
    padding: 20,
    paddingBottom: 50,
    backgroundColor: '#fff7f2',
  },
  adminHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 22,
  },
  adminTitle: { fontSize: 27, fontWeight: '900', color: '#332925' },
  adminSubtitle: { color: '#81736e', marginTop: 3 },
  adminLogout: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1e3dc' },
  adminForm: { backgroundColor: '#fff', borderRadius: 20, padding: 17, marginBottom: 24, elevation: 3, shadowColor: '#5d342d', shadowOpacity: 0.08, shadowRadius: 12 },
  adminSectionTitle: { fontSize: 18, fontWeight: '900', color: '#443631', marginBottom: 14 },
  adminDescription: { minHeight: 90, borderWidth: 1, borderColor: '#eaded8', borderRadius: 14, padding: 14, color: '#332925', backgroundColor: '#fffaf7', textAlignVertical: 'top', marginBottom: 12 },
  adminPreview: { width: '100%', height: 170, borderRadius: 14, marginBottom: 12, backgroundColor: '#eee5e0' },
  availabilityRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, marginBottom: 8 },
  availabilityText: { color: '#554944', fontWeight: '700', marginLeft: 8 },
  adminMessage: { color: '#7b463d', fontWeight: '700', textAlign: 'center', marginBottom: 10 },
  adminFormActions: { flexDirection: 'row', alignItems: 'center' },
  adminSaveButton: { flex: 1 },
  adminCancelButton: { minHeight: 52, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', marginRight: 9, borderRadius: 14, backgroundColor: '#eee5e0' },
  adminCancelText: { color: '#665853', fontWeight: '800' },
  adminProductCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 16, padding: 10, marginBottom: 11 },
  adminProductImage: { width: 60, height: 60, borderRadius: 12, backgroundColor: '#eee5e0' },
  adminProductInfo: { flex: 1, marginLeft: 11 },
  adminProductName: { color: '#332925', fontSize: 15, fontWeight: '900' },
  adminProductMeta: { color: '#81736e', fontSize: 13, marginTop: 4 },
  adminIconButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  cashierMessage: { color: '#7b463d', fontWeight: '800', textAlign: 'center', backgroundColor: '#f1e3dc', padding: 12, borderRadius: 12, marginBottom: 14 },
  cashierCard: { backgroundColor: '#fff', borderRadius: 18, padding: 16, marginBottom: 14, elevation: 2 },
  cashierOrderHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 11 },
  cashierTotal: { color: '#7b463d', fontSize: 17, fontWeight: '900' },
  cashierItem: { color: '#665853', fontSize: 14, marginBottom: 3 },
  cashierStatus: { color: '#443631', fontWeight: '900', marginTop: 10, marginBottom: 11 },
  cashierActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  cashierButton: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#dbc7bd', borderRadius: 11, paddingHorizontal: 10, paddingVertical: 9 },
  cashierButtonHighlight: { backgroundColor: '#7b463d', borderColor: '#7b463d' },
  cashierButtonText: { color: '#7b463d', fontSize: 12, fontWeight: '800', marginLeft: 5 },
  cashierButtonTextHighlight: { color: '#fff' },
  checkoutTitle: { color: '#443631', fontSize: 15, fontWeight: '900', marginBottom: 9, marginTop: 5 },
  paymentOptions: { flexDirection: 'row', gap: 9, marginBottom: 16 },
  paymentOption: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#dbc7bd', borderRadius: 12, paddingVertical: 11 },
  paymentOptionSelected: { backgroundColor: '#7b463d', borderColor: '#7b463d' },
  paymentOptionText: { color: '#7b463d', fontWeight: '800', marginLeft: 7 },
  paymentOptionTextSelected: { color: '#fff' },
  promoInput: { borderWidth: 1, borderColor: '#dbc7bd', borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, color: '#332925', marginBottom: 15, backgroundColor: '#fff' },
  discountLabel: { color: '#4f7b55', fontWeight: '800', marginBottom: 7 },
  cancelOrderButton: { alignSelf: 'flex-start', borderWidth: 1, borderColor: '#b33a3a', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, marginTop: 10 },
  cancelOrderText: { color: '#b33a3a', fontWeight: '800', fontSize: 12 },
  scanScreen: {
    flex: 1,
    backgroundColor: '#1d1816',
    justifyContent: 'space-between',
  },
  scanShade: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(24, 18, 16, 0.48)',
  },
  scanHeader: {
    paddingHorizontal: 24,
    paddingTop: 34,
    alignItems: 'center',
  },
  accountRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  accountName: {
    flex: 1,
    color: '#fff',
    fontWeight: '800',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  logoutText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
    marginLeft: 5,
  },
  scanTitle: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '800',
  },
  scanSubtitle: {
    color: '#f2ebe6',
    fontSize: 14,
    fontWeight: '700',
    marginTop: 34,
    textAlign: 'center',
  },
  scanFrameWrap: {
    alignSelf: 'center',
    width: '72%',
    maxWidth: 330,
    aspectRatio: 0.74,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cornerTopLeft: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 52,
    height: 52,
    borderTopWidth: 5,
    borderLeftWidth: 5,
    borderColor: '#fff',
    borderTopLeftRadius: 14,
  },
  cornerTopRight: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 52,
    height: 52,
    borderTopWidth: 5,
    borderRightWidth: 5,
    borderColor: '#fff',
    borderTopRightRadius: 14,
  },
  cornerBottomLeft: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 52,
    height: 52,
    borderBottomWidth: 5,
    borderLeftWidth: 5,
    borderColor: '#fff',
    borderBottomLeftRadius: 14,
  },
  cornerBottomRight: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 52,
    height: 52,
    borderBottomWidth: 5,
    borderRightWidth: 5,
    borderColor: '#fff',
    borderBottomRightRadius: 14,
  },
  tableCard: {
    width: '72%',
    maxWidth: 230,
    minHeight: 270,
    backgroundColor: '#f7ede5',
    borderRadius: 8,
    alignItems: 'center',
    paddingVertical: 18,
    paddingHorizontal: 18,
    shadowColor: '#000',
    shadowOpacity: 0.24,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 14 },
    elevation: 9,
  },
  brandBadge: {
    width: 36,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#fffaf7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  brandName: {
    color: '#5b312b',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0,
  },
  tableLabel: {
    marginTop: 16,
    color: '#332925',
    fontSize: 21,
    fontWeight: '700',
  },
  fakeQr: {
    width: 118,
    height: 118,
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: '#fff',
    padding: 7,
  },
  qrCell: {
    width: '10%',
    aspectRatio: 1,
  },
  qrCellDark: {
    backgroundColor: '#141414',
  },
  qrCellLight: {
    backgroundColor: '#fff',
  },
  thanksText: {
    marginTop: 14,
    color: '#5b312b',
    fontSize: 14,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  scanActions: {
    paddingHorizontal: 24,
    paddingBottom: 34,
    gap: 12,
  },
  secondaryScanButton: {
    height: 50,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  secondaryScanText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },
  scanButton: {
    height: 54,
    borderRadius: 8,
    backgroundColor: '#7b463d',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  scanButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
  },
  screen: {
    flex: 1,
    backgroundColor: '#fffaf7',
  },
  header: {
    height: 74,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fffaf7',
    borderBottomWidth: 1,
    borderBottomColor: '#f0e7e2',
  },
  headerIconButton: {
    width: 42,
    height: 42,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledButton: {
    opacity: 0.62,
  },
  headerTitleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 120,
  },
  headerTitle: {
    color: '#332925',
    fontSize: 17,
    fontWeight: '800',
  },
  headerSubtitle: {
    color: '#8f8580',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  headerBadge: {
    position: 'absolute',
    top: 6,
    right: 4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#7b463d',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  headerBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '900',
  },
  scrollArea: {
    flex: 1,
  },
  menuContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 118,
  },
  searchBox: {
    height: 48,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#f0e7e2',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    height: 48,
    color: '#332925',
    fontSize: 15,
    fontWeight: '600',
  },
  categoryRow: {
    paddingVertical: 18,
    gap: 10,
  },
  dataSourceRow: {
    minHeight: 34,
    marginTop: 12,
    borderRadius: 8,
    backgroundColor: '#f4ece7',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dataSourceText: {
    color: '#6f6560',
    fontSize: 13,
    fontWeight: '800',
  },
  categoryPill: {
    height: 40,
    minWidth: 70,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#f0e7e2',
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryPillActive: {
    backgroundColor: '#7b463d',
    borderColor: '#7b463d',
  },
  categoryText: {
    color: '#6f6560',
    fontSize: 14,
    fontWeight: '800',
  },
  categoryTextActive: {
    color: '#fff',
  },
  menuList: {
    gap: 14,
  },
  menuItem: {
    minHeight: 104,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#f0e7e2',
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#2a1e1a',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  menuImage: {
    width: 86,
    height: 86,
    borderRadius: 8,
    backgroundColor: '#efe7e2',
  },
  menuInfo: {
    flex: 1,
    minHeight: 84,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  itemTitleRow: {
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  itemName: {
    flex: 1,
    color: '#332925',
    fontSize: 16,
    fontWeight: '900',
  },
  quantityBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#e8f0e3',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  quantityBadgeText: {
    color: '#5d6f5a',
    fontSize: 12,
    fontWeight: '900',
  },
  itemDescription: {
    color: '#9b928e',
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
    marginTop: 2,
  },
  itemPrice: {
    color: '#332925',
    fontSize: 16,
    fontWeight: '900',
    marginTop: 6,
  },
  addButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#7b463d',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomNav: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 82,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#efe7e2',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingBottom: 12,
  },
  navItem: {
    width: 96,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navIconWrap: {
    width: 30,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navLabel: {
    color: '#9d9692',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 3,
  },
  navLabelActive: {
    color: '#7b463d',
  },
  navBadge: {
    position: 'absolute',
    top: -5,
    right: -7,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: '#7b463d',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  navBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '900',
  },
  cartContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 118,
    gap: 14,
  },
  cartItem: {
    minHeight: 98,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#f0e7e2',
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  cartImage: {
    width: 76,
    height: 76,
    borderRadius: 8,
    backgroundColor: '#efe7e2',
  },
  cartInfo: {
    flex: 1,
    minHeight: 76,
    paddingHorizontal: 12,
    justifyContent: 'space-between',
  },
  cartItemName: {
    color: '#332925',
    fontSize: 16,
    fontWeight: '900',
  },
  cartItemUnit: {
    color: '#a19894',
    fontSize: 13,
    fontWeight: '800',
  },
  stepper: {
    width: 110,
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepperButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#f4ece7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: {
    color: '#332925',
    fontSize: 15,
    fontWeight: '900',
    minWidth: 24,
    textAlign: 'center',
  },
  cartLineTotal: {
    color: '#332925',
    fontSize: 15,
    fontWeight: '900',
    minWidth: 76,
    textAlign: 'right',
  },
  summary: {
    marginTop: 8,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#f0e7e2',
    padding: 18,
    gap: 14,
  },
  summaryRow: {
    minHeight: 26,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  summaryLabel: {
    color: '#8f8580',
    fontSize: 15,
    fontWeight: '800',
  },
  summaryValue: {
    color: '#332925',
    fontSize: 15,
    fontWeight: '900',
  },
  summaryDivider: {
    height: 1,
    backgroundColor: '#f0e7e2',
  },
  totalLabel: {
    color: '#332925',
    fontSize: 18,
    fontWeight: '900',
  },
  totalValue: {
    color: '#332925',
    fontSize: 18,
    fontWeight: '900',
  },
  orderButton: {
    height: 54,
    borderRadius: 8,
    backgroundColor: '#7b463d',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  orderButtonDisabled: {
    opacity: 0.7,
  },
  orderButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '900',
  },
  emptyState: {
    minHeight: 360,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 10,
  },
  emptyTitle: {
    color: '#332925',
    fontSize: 20,
    fontWeight: '900',
    marginTop: 8,
  },
  emptyText: {
    color: '#8f8580',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyButton: {
    height: 46,
    borderRadius: 8,
    backgroundColor: '#7b463d',
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  emptyButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '900',
  },
  orderContent: {
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 118,
    gap: 14,
  },
  historyHeader: {
    display: 'none',
    minHeight: 52,
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  historyTitle: {
    color: '#332925',
    fontSize: 18,
    fontWeight: '900',
  },
  historyHint: {
    color: '#8f8580',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  historyLoading: {
    color: '#7b463d',
    fontSize: 13,
    fontWeight: '900',
  },
  ordersMessageRow: {
    display: 'none',
    minHeight: 38,
    borderRadius: 8,
    backgroundColor: '#f4ece7',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ordersMessageText: {
    flex: 1,
    color: '#6f6560',
    fontSize: 12,
    fontWeight: '800',
  },
  savedOrdersList: {
    gap: 12,
  },
  savedOrderCard: {
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#f0e7e2',
    padding: 14,
    gap: 10,
  },
  savedOrderTopRow: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  savedOrderTitleWrap: {
    flex: 1,
  },
  savedOrderId: {
    color: '#332925',
    fontSize: 15,
    fontWeight: '900',
  },
  savedOrderMeta: {
    color: '#8f8580',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  savedOrderTotal: {
    color: '#332925',
    fontSize: 15,
    fontWeight: '900',
  },
  savedOrderStatus: {
    alignSelf: 'flex-start',
    minHeight: 30,
    borderRadius: 8,
    backgroundColor: '#e8f0e3',
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  savedOrderStatusText: {
    color: '#5d6f5a',
    fontSize: 12,
    fontWeight: '900',
  },
  savedOrderLines: {
    gap: 8,
  },
  orderCard: {
    display: 'none',
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#f0e7e2',
    padding: 20,
    alignItems: 'center',
    gap: 12,
  },
  successIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#5d6f5a',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  orderTitle: {
    color: '#332925',
    fontSize: 22,
    fontWeight: '900',
  },
  orderSubtitle: {
    color: '#8f8580',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  syncErrorText: {
    color: '#8f5f2d',
    fontSize: 13,
    fontWeight: '800',
    textAlign: 'center',
  },
  statusPill: {
    height: 36,
    borderRadius: 8,
    backgroundColor: '#e8f0e3',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  statusText: {
    color: '#5d6f5a',
    fontSize: 14,
    fontWeight: '900',
  },
  orderLines: {
    width: '100%',
    gap: 10,
    marginTop: 8,
  },
  orderLine: {
    minHeight: 26,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  orderLineName: {
    flex: 1,
    color: '#332925',
    fontSize: 14,
    fontWeight: '800',
  },
  orderLinePrice: {
    color: '#332925',
    fontSize: 14,
    fontWeight: '900',
  },
});
