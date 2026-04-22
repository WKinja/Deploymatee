import AsyncStorage from '@react-native-async-storage/async-storage';
import { Audio } from "expo-av";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text, TextInput, TouchableOpacity,
  View
} from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from "react-native-webview";

const PRODUCTION_URL = "https://deploy-3or5.onrender.com";

let API_BASE;
if (__DEV__) {
  if (Platform.OS === "ios") {
    API_BASE = "http://localhost:4000";
  } else if (Platform.OS === "android") {
    const isEmulator =
      Platform.constants?.Brand === "google" ||
      Platform.constants?.Manufacturer === "Google" ||
      Platform.constants?.Model?.includes("Android SDK");
    API_BASE = isEmulator ? "http://10.0.2.2:4000" : (PRODUCTION_URL || "http://localhost:4000");
  } else {
    if (typeof window !== 'undefined' && window.location) {
      const hostname = window.location.hostname;
      API_BASE = hostname === 'localhost' || hostname === '127.0.0.1'
        ? `http://localhost:4000`
        : (PRODUCTION_URL || `${window.location.protocol}//${hostname}:4000`);
    } else {
      API_BASE = PRODUCTION_URL || "http://localhost:4000";
    }
  }
} else {
  API_BASE = PRODUCTION_URL;
}

console.log("Platform:", Platform.OS, "| API_BASE:", API_BASE);

const SESSION_POLL_INTERVAL_MS = 5 * 60 * 1000;
const BANNER_SHOW_HOURS_THRESHOLD = 25;

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const IS_TABLET = SCREEN_WIDTH >= 768;

const LayoutWrapper = ({ children, isModal = false }) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: '#81348d' }}>
      <StatusBar barStyle="light-content" translucent={true} backgroundColor="transparent" />
      <View style={{ height: insets.top, backgroundColor: '#81348d', width: '100%' }} />
      <View style={{ flex: 1, backgroundColor: isModal ? '#fff' : '#f3f4f6' }}>
        {children}
      </View>
      {isModal && <View style={{ height: 0, backgroundColor: '#fff' }} />}
    </View>
  );
};

function safeStr(val) {
  if (val === null || val === undefined) return "";
  if (typeof val === "string") return val.trim();
  if (typeof val === "object") return "";
  return String(val).trim();
}

function showAlert(title, message, buttons) {
  if (Platform.OS === "web") {
    if (!buttons || buttons.length === 0) {
      window.alert(`${title}\n\n${message || ""}`);
      return;
    }
    const confirmBtn = buttons.find((b) => b.style !== "cancel");
    const cancelBtn = buttons.find((b) => b.style === "cancel");
    if (confirmBtn && cancelBtn) {
      const yes = window.confirm(`${title}\n\n${message || ""}`);
      if (yes && confirmBtn.onPress) confirmBtn.onPress();
      else if (!yes && cancelBtn.onPress) cancelBtn.onPress();
    } else {
      window.alert(`${title}\n\n${message || ""}`);
      if (buttons[0]?.onPress) buttons[0].onPress();
    }
  } else {
    Alert.alert(title, message, buttons);
  }
}

let _onSessionExpired = null;
function setSessionExpiredHandler(handler) { _onSessionExpired = handler; }

async function authedFetch(url, options = {}, token) {
  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: options.body ? (typeof options.body === "string" ? options.body : JSON.stringify(options.body)) : undefined,
    });
    if (response.status === 401 || response.status === 403) {
      if (_onSessionExpired) _onSessionExpired();
      return { sessionExpired: true };
    }
    return await response.json();
  } catch (error) { return { success: false, error: error.message }; }
}

async function testConnection() {
  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 10000);
    const response = await fetch(`${API_BASE}/health`, { signal: controller.signal });
    clearTimeout(tid);
    if (response.ok) return { success: true, data: await response.json() };
    return { success: false, error: `Server returned ${response.status}` };
  } catch (e) { return { success: false, error: "Server unreachable" }; }
}

async function checkZohoStatus(token) { return authedFetch(`${API_BASE}/api/zoho/status`, {}, token); }
async function fetchCandidateDetails(token) { return authedFetch(`${API_BASE}/api/zoho/my-deals`, {}, token); }

async function getDocumentMetadata(documentType, candidateId, token) {
  try {
    const response = await fetch(`${API_BASE}/api/documents/metadata/${candidateId}/${documentType}`, {
      method: "GET", headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
    });
    if (response.status === 401 || response.status === 403) {
      if (_onSessionExpired) _onSessionExpired();
      return { sessionExpired: true };
    }
    if (!response.ok) return { success: false, error: "Document not found" };
    return await response.json();
  } catch (error) { return { success: false, error: error.message }; }
}

async function requestOTP(email) {
  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 15000);
    const response = await fetch(`${API_BASE}/api/auth/request-otp`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }), signal: controller.signal,
    });
    clearTimeout(tid);
    return await response.json();
  } catch (error) {
    if (error.name === "AbortError") return { success: false, message: "Request timed out. Please try again in 30 seconds." };
    return { success: false, message: "Could not reach server. Check your connection and try again." };
  }
}

async function verifyOTP(email, otp) {
  try {
    const response = await fetch(`${API_BASE}/api/auth/verify-otp`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, otp: String(otp).replace(/\D/g, "").trim() }),
    });
    return await response.json();
  } catch (error) { return { success: false, error: error.message }; }
}

async function confirmArrival(token) {
  return authedFetch(`${API_BASE}/api/flights/confirm-arrival`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) }, token);
}

async function fetchSessionInfo(token) { return authedFetch(`${API_BASE}/api/auth/session-info`, {}, token); }

const DOCUMENTS_CHECKLIST = [
  { id: "passport", category: "Important Documents", title: "Passport", description: "Check expiry date + keep copies (paper + offline digital).", icon: "🛂" },
  { id: "visa", category: "Important Documents", title: "Visa (Sealed Envelope)", description: "Hand over once you land in the US.", icon: "📩" },
  { id: "boarding_pass", category: "Important Documents", title: "Boarding pass / e-ticket", description: "Save offline + screenshot backup.", icon: "🎫" },
  { id: "travel_insurance", category: "Important Documents", title: "Travel insurance details", description: "Policy number + hotline + claim steps.", icon: "🛡️" },
  { id: "hotel_confirmation", category: "Important Documents", title: "Hotel / accommodation confirmation", description: "Address + booking reference + check-in time.", icon: "🏨" },
  { id: "emergency_contacts", category: "Important Documents", title: "Emergency contacts", description: "Family + embassy/consulate + doctor (if relevant).", icon: "📞" },
  { id: "payment_cards", category: "Additional Items", title: "Payment cards + some cash", description: "Carry in separate places as backup.", icon: "💳" },
  { id: "medication", category: "Additional Items", title: "Medication + prescriptions", description: "Keep in carry-on. Bring prescription proof if needed.", icon: "💊" },
  { id: "vaccination_card", category: "Additional Items", title: "Vaccination card / health docs", description: "Depends on route & regulations.", icon: "💉" },
  { id: "power_bank", category: "Additional Items", title: "Power bank + adapters", description: "Keep charged; confirm airline carry rules.", icon: "🔋" },
];

const FAQ_DATA = [
  { id: "faq1", question: "What documents do I need before leaving my home country?", answer: "• Passport (valid for at least 6 months beyond travel date)\n• Visa (H-1B, EB-3 or appropriate work category)\n• Flight itinerary\n• Employment contract / offer letter\n• Nursing credentials (hard copies + digital)\n• Vaccination / immunization records\n• Licensing documents (NCLEX, CGFNS, etc.)" },
  { id: "faq2", question: "How early should I arrive at the airport?", answer: "For international flights, arrive 3 hours before departure." },
  { id: "faq3", question: "What items should I pack in my carry on?", answer: "• Passport + visa\n• All immigration documents\n• Important contact numbers (employer, concierge, deployment specialist, agency)\n• Change of clothes\n• Essential medications\n• Phone charger + adapter\n• Cash and bank cards" },
  { id: "faq4", question: "Can I bring my medications to the U.S.?", answer: "Yes, if they are:\n• In original packaging\n• Accompanied by a doctor's prescription\n• Clearly labeled\n\nSome medicines available overseas may not be allowed in the U.S., so carrying documentation is important." },
  { id: "faq5", question: "Do I need travel insurance?", answer: "Infinity Care Partners does not provide travel insurance, but you can purchase if you feel inclined to do so for the following:\n• Medical emergencies\n• Lost baggage" },
  { id: "faq6", question: "What should I expect at U.S. immigration?", answer: "You'll go through:\n1. Primary inspection (passport check, fingerprints, questions)\n2. Secondary inspection (if needed for visa review)\n3. Customs declaration\n4. Baggage claim" },
  { id: "faq7", question: "What questions will the immigration officer ask me?", answer: "Common questions include:\n• Purpose of travel\n• Employer's name\n• Where you will live\n• Length of intended stay\n• Job role" },
  { id: "faq8", question: "What documents do I show at immigration?", answer: "• Passport\n• Visa\n• Offer letter or employment contract\n• Immigration petition approval (I-797 if required)" },
  { id: "faq9", question: "What should I do if I am sent to secondary inspection?", answer: "Stay calm.\nAnswer questions clearly and honestly.\nProvide documents when requested.\nThis is a normal procedure for many working professionals." },
  { id: "faq10", question: "What items am I not allowed to bring into the U.S.?", answer: "• Fresh fruits & vegetables\n• Meat, poultry, and dairy\n• Plants and seeds\n• Large amounts of cash without declaration ($10,000+)" },
  { id: "faq11", question: "How much luggage can I bring on an international flight?", answer: "This varies by airline, but most allow:\n• 1 or 2 checked bags (23–32 kg each) - ICP will always cover 2\n• 1 carry on\n• 1 personal item\n• Additional bags to be checked at nurse cost" },
  { id: "faq12", question: "What do I do if my luggage is lost?", answer: "Go to the airline's baggage counter before leaving the airport.\nProvide:\n• Baggage tag\n• Flight number\n• Local U.S. address where bags can be delivered" },
  { id: "faq13", question: "What are typical airport transportation options?", answer: "Dependent upon where you are in the travel process:\n• Ride-share (Uber, Lyft)\n• Taxi\n• Airport shuttles\n• Infinity Care Partner-arranged pickup\n• Public transportation (city dependent)" },
  { id: "faq14", question: "Can I buy a SIM card at the airport?", answer: "Yes—most major airports have kiosks.\nOptions include:\n• AT&T\n• Verizon\n• T-Mobile\nNote: time is allocated for this post-arrival" },
  { id: "faq15", question: "Can I use WhatsApp or Viber after arriving?", answer: "Yes - messaging apps work normally in the U.S." },
  { id: "faq16", question: "Do I need any vaccines to enter the U.S.?", answer: "No specific vaccines are required for entry, but your employer may require:\n• TB testing\n• Hepatitis B\n• MMR\n• Varicella\n• COVID-19" },
  { id: "faq17", question: "What should I do if I get sick during travel?", answer: "Most international airports have clinics.\nYou can also contact your:\n• Travel insurance provider if self-purchased\n• Deployment Specialist, Concierge or Agency emergency contact" },
  { id: "faq18", question: "Should I exchange money before I travel?", answer: "It's helpful to have at least:\n• $50–100 USD in cash\n• Or a card that works internationally" },
  { id: "faq19", question: "What can I expect during the employer meet & greet?", answer: "• Hospital tour\n• HR paperwork\n• Facility policies\n• Unit & team member introductions" },
  { id: "faq20", question: "What if my flight is delayed or canceled?", answer: "Airlines must rebook you on the next available flight.\nAlways notify:\n• Your employer\n• Your recruiter\n• Your pickup contact" },
  { id: "faq21", question: "What if I miss my connecting flight?", answer: "• Go to the airline's transfer desk. They will rebook you at no charge.\n• Immediately contact your Deployment Specialist and Concierge" },
  { id: "faq22", question: "Who do I contact in an emergency upon arrival?", answer: "• Recruiter\n• Agency support team\n• Local emergency services (911)" },
  { id: "faq23", question: "What should I do if I feel overwhelmed?", answer: "• Employee Assistance Programs (EAP)\n• Counseling resources\n• Peer support groups\n• International nurse mentors/Connections" },
  { id: "faq24", question: "What do I do with my Visa Packet?", answer: "1. DO NOT OPEN IT\nThe packet must remain sealed. Only a U.S. Customs and Border Protection (CBP) officer is allowed to open it.\n\n2. Carry It in Your Hand Luggage\nKeep the packet in your carry-on bag, not your checked-in luggage.\n\n3. Give It to the CBP Officer When You Arrive\n  • Go to the non-citizen immigration line\n  • Present your passport, your visa, and your sealed visa packet\n  DO NOT LEAVE YOUR PORT OF ENTRY WITH THIS PACKET UNDER ANY CIRCUMSTANCE\n\n4. Keep It Safe and Easy to Access\nStore it in a waterproof folder with: Passport, Offer letter, Letter from your employer, I-797 approval (if applicable)\n\n5. What If You Lose Your Visa Packet?\nContact immediately:\n  • Your Deployment Specialist\n  • Infinity Care Partners\n  • The U.S. consulate that issued the visa\n\n6. Do Not Give It to Anyone Other Than U.S. Immigration Officers" },
];

const SHOPPING_LIST = {
  intro: "This list includes suggested items to help you settle in comfortably on your first day. While there may be additional things you want or need, we recommend focusing on the essentials to avoid unnecessary purchases. Remember, you can always make another trip later! Prioritize what you truly need for your relocation day and keep things simple.",
  categories: [
    { name: "BEDROOM", icon: "🛏️", items: [{ id: "mattress", name: "Mattress", essential: true }, { id: "pillows", name: "Pillows", essential: true }, { id: "linens", name: "Linens", essential: true }, { id: "extra_blanket", name: "Extra Blanket", essential: false }] },
    { name: "BATHROOM", icon: "🚿", items: [{ id: "towels", name: "Towels", essential: true }, { id: "shower_curtain", name: "Shower Curtain", essential: true }, { id: "shampoo_soap", name: "Shampoo / Soap", essential: true }, { id: "toilet_paper", name: "Toilet Paper", essential: true }] },
    { name: "KITCHEN", icon: "🍳", items: [{ id: "dishes", name: "Dishes", essential: true }, { id: "glasses", name: "Glasses", essential: true }, { id: "utensils", name: "Utensils", essential: true }, { id: "pots_pans", name: "Pots and Pans", essential: true }, { id: "dish_towels", name: "Dish Towels", essential: true }, { id: "groceries", name: "Groceries", essential: true }, { id: "dish_soap", name: "Dish Soap", essential: true }, { id: "dishwasher_detergent", name: "Dishwasher Detergent", essential: true }] },
    { name: "CLEANING ESSENTIALS", icon: "🧹", items: [{ id: "laundry_detergent", name: "Laundry Detergent", essential: true }, { id: "paper_towels", name: "Paper Towels", essential: true }, { id: "toilet_brush", name: "Toilet Brush", essential: true }, { id: "broom_mop", name: "Broom / Mop", essential: true }, { id: "surface_cleaner", name: "Surface Cleaner", essential: true }, { id: "hand_soap", name: "Hand Soap", essential: true }] },
  ],
};

// Replace only the SecureConciergeImage component in your index.js

function SecureConciergeImage({ cd, authToken, conciergeVal }) {
  const [imgError, setImgError] = useState(false);

  // Extract the actual deal ID from whatever format it might be in
  const getDealId = () => {
    if (!cd?.id) return null;
    
    // If it's already a full URL, extract the ID from the end
    if (typeof cd.id === 'string' && cd.id.includes('http')) {
      const match = cd.id.match(/\/([a-zA-Z0-9_-]+)(?:\?|$)/);
      return match ? match[1] : null;
    }
    
    // If it's just a number/ID string
    if (typeof cd.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(cd.id)) {
      return cd.id;
    }
    
    return null;
  };

  const dealId = getDealId();
  
  if (!dealId || imgError) {
    return (
      <View style={styles.conciergeImagePlaceholder}>
        <Text style={styles.conciergeImagePlaceholderText}>
          {conciergeVal && conciergeVal !== "—" ? conciergeVal.charAt(0).toUpperCase() : "👤"}
        </Text>
      </View>
    );
  }

  // Construct the URL correctly
  const cleanBase = API_BASE.replace(/\/$/, "");
  const uri = `${cleanBase}/api/concierge-image/${dealId}?token=${encodeURIComponent(authToken)}`;

  return (
    <View style={styles.conciergeImageContainer}>
      <Image
        source={{ uri }}
        style={styles.conciergeImage}
        resizeMode="cover"
        onError={(e) => {
          // Don't log 404 errors as they're expected when no image exists
          if (e.nativeEvent.error?.includes('404')) {
            console.log("No concierge image available for this candidate");
          } else {
            console.log("Image load error:", e.nativeEvent.error);
          }
          setImgError(true);
        }}
        onLoad={() => {
          console.log("Concierge image loaded successfully");
        }}
      />
    </View>
  );
}

function DocumentViewer({ visible, documentUrl, documentTitle, mimeTypeHint, onClose }) {
  const [loadError, setLoadError] = useState(false);
  const [webViewKey, setWebViewKey] = useState(0);

  useEffect(() => {
    if (visible) {
      setLoadError(false);
      setWebViewKey((k) => k + 1);
    }
  }, [visible, documentUrl]);

  const getViewerUrl = () => {
    if (!documentUrl) return "";
    const isWebpage = mimeTypeHint === "webpage";
    if (isWebpage) return documentUrl;
    
    const isPdf = mimeTypeHint === "pdf" || documentUrl.toLowerCase().includes(".pdf");
    
    if (isPdf && Platform.OS === "android") {
      return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(documentUrl)}`;
    }
    
    return documentUrl;
  };

  const viewableUrl = getViewerUrl();

  const handleOpenExternal = () => {
    if (!documentUrl) return;
    if (Platform.OS === "web") {
      window.open(documentUrl, "_blank");
    } else {
      Linking.openURL(documentUrl).catch(() => showAlert("Error", "Could not open externally."));
    }
  };

  const handleRetry = () => { setLoadError(false); setWebViewKey((k) => k + 1); };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <LayoutWrapper isModal={true}>
        <View style={styles.webViewHeader}>
          <TouchableOpacity style={styles.webViewCloseButton} onPress={onClose}>
            <Text style={styles.webViewCloseText}>← Back</Text>
          </TouchableOpacity>
          <View style={styles.webViewTitleContainer}>
            <Text style={styles.webViewTitle} numberOfLines={1}>{documentTitle || "Viewer"}</Text>
          </View>
          <TouchableOpacity style={styles.webViewActionButtonTextBased} onPress={handleOpenExternal}>
            <Text style={styles.webViewActionTextBased}>Browser</Text>
          </TouchableOpacity>
        </View>

        {loadError ? (
          <View style={styles.docErrorContainer}>
            <Text style={styles.docErrorIcon}>⚠️</Text>
            <Text style={styles.docErrorTitle}>Failed to Load In-App</Text>
            <TouchableOpacity style={styles.docErrorRetryButton} onPress={handleRetry}>
              <Text style={styles.docErrorRetryText}>↺ Retry</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.docErrorRetryButton, { marginTop: 10, backgroundColor: '#1f2937' }]} onPress={handleOpenExternal}>
              <Text style={styles.docErrorRetryText}>Open in Device Browser</Text>
            </TouchableOpacity>
          </View>
        ) : Platform.OS === "web" ? (
          <iframe key={webViewKey} src={viewableUrl} style={{ flex: 1, width: '100%', height: '100%', border: 'none', backgroundColor: '#fff' }} title={documentTitle} onError={() => setLoadError(true)} />
        ) : (
          <WebView
            key={webViewKey}
            source={{ uri: viewableUrl }}
            style={styles.webView}
            startInLoadingState
            javaScriptEnabled
            domStorageEnabled
            allowsInlineMediaPlayback
            originWhitelist={['*']}
            mixedContentMode="always"
            onError={(e) => {
              console.warn("WebView error:", e.nativeEvent);
              setLoadError(true);
            }}
            onHttpError={(e) => {
              if (e.nativeEvent.statusCode >= 400) {
                console.warn("WebView HTTP error:", e.nativeEvent.statusCode);
                setLoadError(true);
              }
            }}
            renderLoading={() => (
              <View style={styles.webViewLoader}>
                <ActivityIndicator size="large" color="#81348d" />
                <Text style={styles.webViewLoaderText}>Loading...</Text>
              </View>
            )}
          />
        )}
      </LayoutWrapper>
    </Modal>
  );
}

export default function App() {
  const [isInitializing, setIsInitializing] = useState(true);
  const [screen, setScreen] = useState("login");
  const [loginEmail, setLoginEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [connectionError, setConnectionError] = useState(null);
  const [userName, setUserName] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [backendConnected, setBackendConnected] = useState(false);
  const [serverChecking, setServerChecking] = useState(false);
  const [candidateData, setCandidateData] = useState(null);
  const [activeTab, setActiveTab] = useState("home");
  const [chatVisible, setChatVisible] = useState(false);
  
  const [webViewVisible, setWebViewVisible] = useState(false);
  const [webViewUrl, setWebViewUrl] = useState("");
  const [webViewTitle, setWebViewTitle] = useState("");
  const [webViewMimeHint, setWebViewMimeHint] = useState(null);

  const [sessionExpiresAt, setSessionExpiresAt] = useState(null);
  const sessionPollRef = useRef(null);

  useEffect(() => {
    const initializeApp = async () => {
      await checkInitialConnection();
      try {
        const storedToken = await AsyncStorage.getItem("authToken");
        const storedEmail = await AsyncStorage.getItem("userEmail");
        const storedName = await AsyncStorage.getItem("userName");

        if (storedToken && storedEmail) {
          setAuthToken(storedToken);
          setUserEmail(storedEmail);
          if (storedName) setUserName(storedName);

          const info = await fetchSessionInfo(storedToken);
          if (info && info.success && !info.sessionExpired) {
            if (info.sessionExpiresAt) setSessionExpiresAt(info.sessionExpiresAt);
            setScreen("dashboard");
            setActiveTab("home");
            startSessionPolling(storedToken);
            fetchCandidateDetails(storedToken).then((details) => {
              if (details && details.success) setCandidateData(details.data);
            });
          } else {
            await handleLogout(true);
          }
        }
      } catch (error) {
        console.log("Failed to restore session", error);
      }
      setIsInitializing(false);
    };

    setSessionExpiredHandler(() => { handleSessionExpired(); });
    initializeApp();

    return () => {
      setSessionExpiredHandler(null);
      stopSessionPolling();
    };
  }, []);

  const checkInitialConnection = async () => {
    setServerChecking(true); setConnectionError(null);
    const result = await testConnection();
    setServerChecking(false); setBackendConnected(result.success);
    if (!result.success) setConnectionError(result.error);
  };

  const startSessionPolling = (token) => {
    if (sessionPollRef.current) clearInterval(sessionPollRef.current);
    const poll = async () => {
      const info = await fetchSessionInfo(token);
      if (info && info.success && info.sessionExpiresAt) setSessionExpiresAt(info.sessionExpiresAt);
    };
    poll();
    sessionPollRef.current = setInterval(poll, SESSION_POLL_INTERVAL_MS);
  };

  const stopSessionPolling = () => {
    if (sessionPollRef.current) { clearInterval(sessionPollRef.current); sessionPollRef.current = null; }
  };

  const handleSessionExpired = () => {
    handleLogout(true);
    showAlert("Session Expired", "Your portal access has expired 48 hours after your arrival. Please contact Infinity Care Partners at info@infinitycarepartners.com or 615-881-5321 if you need further assistance.", [{ text: "OK" }]);
  };

  const isValidEmail = (val) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());

  const handleRequestOTP = async () => {
    if (!loginEmail.trim() || !isValidEmail(loginEmail)) {
      showAlert("Invalid Email", "Please enter a valid email address.");
      return;
    }
    setLoading(true);
    const result = await requestOTP(loginEmail.trim().toLowerCase());
    setLoading(false);
    if (result.success) {
      setScreen("verify");
      if (result.otp) showAlert("OTP Generated", `Your OTP is: ${result.otp}\n\nPlease note it down and enter it on the next screen.`);
      else showAlert("OTP Sent", `A 6-digit code has been sent to\n${loginEmail.trim()}\n\nPlease check your inbox (and spam folder).`);
    } else {
      if (result.requiresZohoConnection) showAlert("System Offline", "Zoho CRM is not connected. Please contact your administrator.", [{ text: "OK" }]);
      else showAlert("Error", result.message || result.error || "Failed to send OTP. Please check your connection.");
    }
  };

  const handleResendOTP = async () => {
    if (!loginEmail.trim() || !isValidEmail(loginEmail)) {
      showAlert("Invalid Email", "Please enter a valid email address.");
      return;
    }
    setLoading(true);
    const result = await requestOTP(loginEmail.trim().toLowerCase());
    setLoading(false);
    if (result.success) {
      showAlert("OTP Sent", `A new 6-digit code has been sent to\n${loginEmail.trim()}`);
    } else {
      showAlert("Error", result.message || "Failed to resend OTP. Please try again.");
    }
  };

  const handleVerifyOTP = async () => {
    const cleanOtp = String(otp).replace(/\D/g, "").trim();
    if (!cleanOtp || cleanOtp.length !== 6) {
      showAlert("Invalid OTP", "Please enter the 6-digit code sent to your email.");
      return;
    }
    setLoading(true);
    const result = await verifyOTP(loginEmail.trim().toLowerCase(), cleanOtp);
    setLoading(false);

    if (result.success && result.token) {
      const newToken = result.token;
      const userE = result.user?.email || loginEmail.trim().toLowerCase();
      const userN = result.user?.name || loginEmail.split("@")[0];

      setAuthToken(newToken);
      setUserEmail(userE);
      setUserName(userN);
      if (result.sessionInfo?.sessionExpiresAt) setSessionExpiresAt(result.sessionInfo.sessionExpiresAt);
      setScreen("dashboard"); setActiveTab("home");

      try {
        await AsyncStorage.setItem("authToken", newToken);
        await AsyncStorage.setItem("userEmail", userE);
        await AsyncStorage.setItem("userName", userN);
      } catch (e) { console.warn("Failed to persist session"); }

      startSessionPolling(newToken);
      fetchCandidateDetails(newToken).then((details) => { if (details && details.success) setCandidateData(details.data); });
    } else {
      showAlert("Error", result.message || "Invalid OTP. Please try again.");
    }
  };

  const handleLogout = async (silent = false) => {
    stopSessionPolling();
    setAuthToken("");
    if (!silent) setLoginEmail("");
    setUserEmail("");
    setOtp("");
    setUserName("");
    setCandidateData(null);
    setSessionExpiresAt(null);
    setScreen("login");
    setChatVisible(false);

    try {
      await AsyncStorage.removeItem("authToken");
      await AsyncStorage.removeItem("userEmail");
      await AsyncStorage.removeItem("userName");
    } catch (e) {}
  };

  const openDocument = async (documentType, title) => {
    if (!candidateData?.id) return showAlert("Error", "Candidate info not found.");

    setLoading(true);
    try {
      const metadata = await getDocumentMetadata(documentType, candidateData.id, authToken);
      if (metadata.sessionExpired) {
        handleLogout();
        return;
      }
      const docPath = metadata.endpoint || metadata.documentUrl;
      if (!metadata.success || !docPath) {
        setLoading(false);
        return showAlert("Document Not Available", `The ${title} hasn't been uploaded yet.`);
      }

      const cleanBase = API_BASE.replace(/\/$/, "");
      const fullUrl = docPath.startsWith("http") ? docPath : `${cleanBase}${docPath}`;
      const separator = fullUrl.includes('?') ? '&' : '?';
      const finalUrl = `${fullUrl}${separator}token=${encodeURIComponent(authToken)}`;

      setWebViewMimeHint(metadata.mimeType || "pdf");
      setWebViewTitle(title);
      setWebViewUrl(finalUrl);
      setWebViewVisible(true);
    } catch (error) {
      showAlert("Error", "Failed to load document.");
    } finally {
      setLoading(false);
    }
  };

  const openInAppBrowser = (url, title = "Web Browser") => {
    const rawUrl = safeStr(url);
    if (!rawUrl || rawUrl === "—") return showAlert("No Link", "No link available for this item.");
    const validUrl = rawUrl.startsWith("http") ? rawUrl : "https://" + rawUrl;

    if (Platform.OS === "web") {
      window.open(validUrl, "_blank");
    } else {
      setWebViewMimeHint("webpage");
      setWebViewTitle(title);
      setWebViewUrl(validUrl);
      setWebViewVisible(true);
    }
  };

  if (isInitializing) {
    return (
      <SafeAreaProvider><LayoutWrapper><View style={[styles.container, { justifyContent: "center", alignItems: "center" }]}><ActivityIndicator size="large" color="#81348d" /></View></LayoutWrapper></SafeAreaProvider>
    );
  }

  if (screen === "login") return <SafeAreaProvider><LoginScreen email={loginEmail} setEmail={setLoginEmail} loading={loading} handleRequestOTP={handleRequestOTP} /></SafeAreaProvider>;
  if (screen === "verify") return <SafeAreaProvider><VerifyScreen email={loginEmail} otp={otp} setOtp={setOtp} loading={loading} handleVerifyOTP={handleVerifyOTP} handleResendOTP={handleResendOTP} goBack={() => setScreen("login")} /></SafeAreaProvider>;

  if (screen === "dashboard") {
    return (
      <SafeAreaProvider>
        <>
          <DashboardScreen
            authToken={authToken}
            userName={userName}
            userEmail={userEmail}
            candidateData={candidateData}
            handleLogout={() => handleLogout(false)}
            handleSessionExpired={handleSessionExpired}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            openInAppBrowser={openInAppBrowser}
            openDocument={openDocument}
            loading={loading}
            connectionError={connectionError}
            setConnectionError={setConnectionError}
            sessionExpiresAt={sessionExpiresAt}
            onOpenChat={() => setChatVisible(true)}
          />
          <DocumentViewer
            visible={webViewVisible}
            documentUrl={webViewUrl}
            documentTitle={webViewTitle}
            mimeTypeHint={webViewMimeHint}
            onClose={() => { setWebViewVisible(false); setWebViewMimeHint(null); }}
          />
          <ChatModal
            visible={chatVisible}
            onClose={() => setChatVisible(false)}
            authToken={authToken}
            userName={userName}
            userEmail={userEmail}
            candidateData={candidateData}
            handleSessionExpired={handleSessionExpired}
          />
        </>
      </SafeAreaProvider>
    );
  }
  return null;
}

function SessionExpiryBanner({ sessionExpiresAt }) {
  const [timeLeft, setTimeLeft] = useState(null);
  useEffect(() => {
    if (!sessionExpiresAt) { setTimeLeft(null); return; }
    const update = () => { const ms = sessionExpiresAt - Date.now(); setTimeLeft(ms > 0 ? ms : 0); };
    update();
    const interval = setInterval(update, 60 * 1000);
    return () => clearInterval(interval);
  }, [sessionExpiresAt]);
  if (!timeLeft || timeLeft <= 0) return null;
  const hours = timeLeft / 3600000;
  if (hours > BANNER_SHOW_HOURS_THRESHOLD) return null;
  const hoursLeft = Math.floor(hours);
  const minutesLeft = Math.floor((timeLeft % 3600000) / 60000);
  const isUrgent = hours < 2;
  return (
    <View style={[styles.expiryBanner, isUrgent && styles.expiryBannerUrgent]}>
      <Text style={styles.expiryBannerIcon}>{isUrgent ? "🔴" : "⚠️"}</Text>
      <Text style={styles.expiryBannerText}>
        Portal access expires in{" "}
        <Text style={styles.expiryBannerBold}>{hoursLeft > 0 ? `${hoursLeft}h ${minutesLeft}m` : `${minutesLeft}m`}</Text>
        {" "}— save any important contact details now.
      </Text>
    </View>
  );
}

function LoginScreen({ email, setEmail, loading, handleRequestOTP }) {
  const insets = useSafeAreaInsets();

  return (
    <LayoutWrapper>
      <View style={styles.icpHeader}>
        <View style={styles.headerLeft}>
          <Image source={require("./logo.png")} style={styles.logo} resizeMode="contain" />
          <View style={styles.headerTextContainer}>
            <Text style={styles.icpTitle}>Infinity Care Partners</Text>
            <Text style={styles.icpSubtitle}>Candidate Travel Portal</Text>
          </View>
        </View>
      </View>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          contentContainerStyle={[styles.loginContent, { paddingBottom: Math.max(insets.bottom + 20, 40) }]}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={[styles.loginCard, IS_TABLET && styles.loginCardTablet]}>
            <Text style={styles.welcomeTitle}>Welcome</Text>
            <Text style={styles.welcomeSubtitle}>Enter your registered email address to receive a one-time login code</Text>
            <View style={styles.inputContainer}>
              <Text style={styles.inputLabel}>Email Address</Text>
              <TextInput
                style={styles.input}
                placeholder="yourname@example.com"
                placeholderTextColor="#9ca3af"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!loading}
                returnKeyType="done"
                onSubmitEditing={handleRequestOTP}
              />
            </View>
            <TouchableOpacity style={[styles.primaryButton, styles.purpleButton, loading && styles.buttonDisabled]} onPress={handleRequestOTP} disabled={loading}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>Send OTP</Text>}
            </TouchableOpacity>
            <View style={styles.securityNote}><Text style={styles.securityNoteText}>📧 A 6-digit code will be sent to your email</Text></View>
          </View>
          <View style={styles.footer}>
            <Text style={styles.footerText}>© {new Date().getFullYear()} Infinity Care Partners</Text>
            <Text style={styles.footerSubtext}>Supporting Your American Dream</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </LayoutWrapper>
  );
}

function VerifyScreen({ email, otp, setOtp, loading, handleVerifyOTP, handleResendOTP, goBack }) {
  const [timer, setTimer] = useState(600);
  const [canResend, setCanResend] = useState(false);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const interval = setInterval(() => {
      setTimer((prev) => { if (prev <= 1) { clearInterval(interval); setCanResend(true); return 0; } return prev - 1; });
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const formatTime = (seconds) => { const m = Math.floor(seconds / 60); const s = seconds % 60; return `${m}:${s < 10 ? "0" : ""}${s}`; };
  const handleResend = async () => { if (!canResend) return; setCanResend(false); setTimer(600); await handleResendOTP(); };
  const handleOtpChange = (val) => { const clean = String(val).replace(/\D/g, ""); setOtp(clean); };

  const maskedEmail = (() => {
    if (!email || !email.includes("@")) return email;
    const [local, domain] = email.split("@");
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}****@${domain}`;
  })();

  return (
    <LayoutWrapper>
      <View style={styles.icpHeader}>
        <View style={styles.headerLeft}>
          <Image source={require("./logo.png")} style={styles.logo} resizeMode="contain" />
          <View style={styles.headerTextContainer}>
            <Text style={styles.icpTitle}>Infinity Care Partners</Text>
            <Text style={styles.icpSubtitle}>Candidate Travel Portal</Text>
          </View>
        </View>
        <TouchableOpacity style={styles.backNavButton} onPress={goBack}><Text style={styles.backNavText}>← Back</Text></TouchableOpacity>
      </View>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          contentContainerStyle={[styles.loginContent, { paddingBottom: Math.max(insets.bottom + 20, 40) }]}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={[styles.loginCard, IS_TABLET && styles.loginCardTablet]}>
            <Text style={styles.welcomeTitle}>Check Your Email</Text>
            <Text style={styles.loginDescription}>We sent a 6-digit code to</Text>
            <Text style={styles.userEmail}>{maskedEmail}</Text>
            <Text style={styles.emailHint}>Can't find it? Check your spam / junk folder.</Text>
            <View style={styles.timerContainer}><View style={styles.timerBox}><Text style={styles.timerLabel}>Code expires in</Text><Text style={[styles.timerValue, timer < 60 ? styles.timerUrgent : null]}>{formatTime(timer)}</Text></View></View>
            <View style={styles.inputContainer}>
              <Text style={styles.inputLabel}>6-Digit Code</Text>
              <TextInput
                style={styles.otpInput}
                placeholder="000000"
                placeholderTextColor="#9ca3af"
                value={otp}
                onChangeText={handleOtpChange}
                keyboardType="number-pad"
                maxLength={6}
                editable={!loading}
                returnKeyType="done"
                onSubmitEditing={handleVerifyOTP}
                autoComplete="one-time-code"
              />
            </View>
            <TouchableOpacity style={[styles.primaryButton, loading && styles.buttonDisabled]} onPress={handleVerifyOTP} disabled={loading}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>Access My Portal</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={[styles.resendButton, (!canResend || loading) && styles.buttonDisabled]} onPress={handleResend} disabled={!canResend || loading}>
              <Text style={styles.resendButtonText}>{canResend ? "📧 Resend Code" : `Resend in ${formatTime(timer)}`}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </LayoutWrapper>
  );
}

function AudioPlayer({ audioFile }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [trackWidth, setTrackWidth] = useState(1);
  const positionRef = useRef(0);
  const durationRef = useRef(0);
  const soundRef = useRef(null);
  const pollRef = useRef(null);

  useEffect(() => {
    const initAudio = async () => {
      try {
        const s = new Audio.Sound();
        await s.loadAsync(audioFile, { shouldPlay: false, isMuted: isMuted });
        soundRef.current = s;
        const status = await s.getStatusAsync();
        if (status.isLoaded && status.durationMillis) {
          durationRef.current = status.durationMillis;
          setDuration(status.durationMillis);
        }
      } catch (error) { console.log("Audio pre-load failed", error); }
    };
    initAudio();
    return () => {
      stopPolling();
      if (soundRef.current) soundRef.current.unloadAsync().catch(() => {});
    };
  }, []);

  const startPolling = () => {
    stopPolling();
    pollRef.current = setInterval(async () => {
      if (soundRef.current) {
        try {
          const status = await soundRef.current.getStatusAsync();
          if (status.isLoaded) {
            positionRef.current = status.positionMillis; setPosition(status.positionMillis);
            if (status.durationMillis && status.durationMillis !== durationRef.current) { durationRef.current = status.durationMillis; setDuration(status.durationMillis); }
            if (status.didJustFinish) { setIsPlaying(false); setPosition(0); positionRef.current = 0; }
          }
        } catch (e) {}
      }
    }, 250);
  };

  const stopPolling = () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };

  const playSound = async () => {
    try {
      if (soundRef.current) { await soundRef.current.playAsync(); setIsPlaying(true); startPolling(); return; }
      const { sound: s } = await Audio.Sound.createAsync(audioFile, { shouldPlay: true, isMuted: isMuted });
      soundRef.current = s; setIsPlaying(true); startPolling();
      const status = await s.getStatusAsync();
      if (status.isLoaded && status.durationMillis) { durationRef.current = status.durationMillis; setDuration(status.durationMillis); }
    } catch (error) { console.log("Audio play failed", error); }
  };

  const pauseSound = async () => { if (soundRef.current) { await soundRef.current.pauseAsync(); setIsPlaying(false); stopPolling(); } };

  const toggleMute = async () => {
    try {
      const nextMuted = !isMuted; setIsMuted(nextMuted);
      if (soundRef.current) await soundRef.current.setIsMutedAsync(nextMuted);
    } catch (e) { console.log("Mute error", e); }
  };

  const handleSeekByFraction = async (fraction) => {
    const dur = durationRef.current;
    if (!soundRef.current || dur <= 0) return;
    const newPos = Math.min(Math.max(fraction * dur, 0), dur);
    await soundRef.current.setPositionAsync(newPos); positionRef.current = newPos; setPosition(newPos);
  };

  const handleSeekEvent = (event) => {
    if (trackWidth <= 1) return;
    const { locationX } = event.nativeEvent;
    const fraction = Math.min(Math.max(locationX / trackWidth, 0), 1);
    handleSeekByFraction(fraction);
  };

  const skipForward = async () => { if (!soundRef.current || durationRef.current <= 0) return; const newPos = Math.min(positionRef.current + 10000, durationRef.current); await soundRef.current.setPositionAsync(newPos); positionRef.current = newPos; setPosition(newPos); };
  const skipBackward = async () => { if (!soundRef.current) return; const newPos = Math.max(positionRef.current - 10000, 0); await soundRef.current.setPositionAsync(newPos); positionRef.current = newPos; setPosition(newPos); };
  const fmt = (ms) => { if (!ms || ms < 0) return "0:00"; const m = Math.floor(ms / 60000); const s = Math.floor((ms % 60000) / 1000); return `${m}:${s < 10 ? "0" : ""}${s}`; };
  const progressPct = duration > 0 ? Math.min((position / duration) * 100, 100) : 0;

  return (
    <View style={styles.audioBar}>
      <TouchableOpacity onPress={skipBackward} style={styles.audioIconBtn}><Text style={[styles.audioCtrlIcon, !soundRef.current && styles.audioCtrlDisabled]}>⏮</Text></TouchableOpacity>
      <TouchableOpacity onPress={isPlaying ? pauseSound : playSound} style={styles.audioIconBtn}><Text style={styles.audioCtrlIcon}>{isPlaying ? "⏸" : "▶"}</Text></TouchableOpacity>
      <TouchableOpacity onPress={skipForward} style={styles.audioIconBtn}><Text style={[styles.audioCtrlIcon, !soundRef.current && styles.audioCtrlDisabled]}>⏭</Text></TouchableOpacity>
      <Text style={styles.audioTimeLabel}>{fmt(position)} / {fmt(duration)}</Text>
      <View
        style={styles.audioProgressTrack}
        onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width || 1)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={handleSeekEvent}
        onResponderMove={handleSeekEvent}
      >
        <View style={styles.audioProgressBg}><View style={[styles.audioProgressFill, { width: `${progressPct}%` }]} /></View>
        {duration > 0 && (<View style={[styles.audioThumb, { left: `${progressPct}%` }]} />)}
      </View>
      <TouchableOpacity onPress={toggleMute} style={styles.audioIconBtn}>
        <Text style={styles.audioVolumeIcon}>{isMuted ? "🔇" : "🔈"}</Text>
      </TouchableOpacity>
    </View>
  );
}

function ChatModal({ visible, onClose, authToken, userName, userEmail, candidateData, handleSessionExpired }) {
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollViewRef = useRef();
  const insets = useSafeAreaInsets();
  const Name = candidateData?.firstName || userName || "there";

  useEffect(() => {
    if (visible && messages.length === 0) {
      setMessages([{ id: "welcome", role: "bot", content: `Hey ${Name}! 👋 I'm your ICP Travel Assistant.\n\nI can help with your flight details, documents, immigration, packing, or anything about your relocation. What do you need?`, timestamp: new Date().toISOString() }]);
    }
  }, [visible]);

  const callLocalAPI = async (userMessage) => {
    const response = await fetch(`${API_BASE}/api/chat/local`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ message: userMessage, userName, userEmail, candidateData }),
    });
    if (response.status === 401 || response.status === 403) { 
      if (handleSessionExpired) handleSessionExpired(); 
      throw new Error("Session expired"); 
    }
    if (!response.ok) throw new Error(`Server error ${response.status}`);
    const data = await response.json();
    if (!data.success) throw new Error(data.error || "Unknown error");
    return data.reply;
  };

  const sendMessage = async () => {
    const userText = inputText.trim();
    if (!userText || loading) return;
    setInputText("");
    const userMsg = { id: Date.now().toString(), role: "user", content: userText, timestamp: new Date().toISOString() };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);
    setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
    try {
      const botText = await callLocalAPI(userText);
      setMessages((prev) => [...prev, { id: (Date.now() + 1).toString(), role: "bot", content: botText, timestamp: new Date().toISOString() }]);
    } catch (error) {
      if (error.message !== "Session expired") {
        setMessages((prev) => [...prev, { id: (Date.now() + 1).toString(), role: "bot", content: `Sorry, I'm having trouble connecting. Please try again or contact your concierge at ${candidateData?.conciergeName || "615-881-5321"}.`, timestamp: new Date().toISOString() }]);
      }
    } finally {
      setLoading(false);
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  const formatChatTime = (ts) => {
    try {
      const d = new Date(ts);
      if (isNaN(d.getTime())) return "";
      let hours = d.getHours();
      const minutes = d.getMinutes();
      const ampm = hours >= 12 ? 'PM' : 'AM';
      hours = hours % 12;
      hours = hours ? hours : 12;
      const minutesStr = minutes < 10 ? '0' + minutes : minutes;
      return `${hours}:${minutesStr} ${ampm}`;
    } catch { return ""; }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <LayoutWrapper>
        <View style={styles.chatHeader}>
          <TouchableOpacity onPress={onClose} style={styles.chatCloseButton}><Text style={styles.chatCloseText}>Back</Text></TouchableOpacity>
          <View style={styles.chatHeaderTitle}><Text style={styles.chatHeaderIcon}>💬</Text><Text style={styles.chatHeaderText}>Travel Assistant</Text></View>
          <View style={styles.chatHeaderPlaceholder} />
        </View>
        <ScrollView style={styles.chatMessages} ref={scrollViewRef} contentContainerStyle={[styles.chatMessagesContent, { paddingBottom: Math.max(insets.bottom, 20) + 80 }]}>
          {messages.map((msg) => (
            <View key={msg.id} style={[styles.messageRow, msg.role === "user" ? styles.userMessageRow : styles.botMessageRow]}>
              {msg.role === "bot" && (<View style={styles.botAvatar}><Text style={styles.botAvatarText}>🤖</Text></View>)}
              <View style={[styles.messageBubble, msg.role === "user" ? styles.userBubble : styles.botBubble]}>
                <Text style={[styles.messageText, msg.role === "user" && styles.userMessageText]}>{msg.content}</Text>
                <Text style={[styles.messageTime, msg.role === "user" && styles.userMessageTime]}>{formatChatTime(msg.timestamp)}</Text>
              </View>
            </View>
          ))}
          {loading && (<View style={[styles.messageRow, styles.botMessageRow]}><View style={styles.botAvatar}><Text style={styles.botAvatarText}>🤖</Text></View><View style={[styles.messageBubble, styles.botBubble, styles.loadingBubble]}><ActivityIndicator size="small" color="#81348d" /></View></View>)}
        </ScrollView>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}>
          <View style={[styles.chatInputContainer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <TextInput style={styles.chatInput} placeholder="Ask me anything about your relocation..." placeholderTextColor="#9ca3af" value={inputText} onChangeText={setInputText} multiline maxLength={500} editable={!loading} returnKeyType="send" blurOnSubmit={false} onSubmitEditing={sendMessage} />
            <TouchableOpacity style={[styles.chatSendButton, (!inputText.trim() || loading) && styles.chatSendButtonDisabled]} onPress={sendMessage} disabled={!inputText.trim() || loading}>
              <Text style={styles.chatSendButtonText}>Send</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </LayoutWrapper>
    </Modal>
  );
}

function DashboardScreen({ 
  authToken, 
  userName, 
  userEmail, 
  candidateData, 
  handleLogout, 
  handleSessionExpired, 
  activeTab, 
  setActiveTab, 
  openInAppBrowser, 
  openDocument, 
  loading: globalLoading,
  connectionError,
  setConnectionError,
  sessionExpiresAt,
  onOpenChat
}) {
  const [backendConnected, setBackendConnected] = useState(false);
  const [zohoConnected, setZohoConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [checkedItems, setCheckedItems] = useState({});
  const [shoppingCheckedItems, setShoppingCheckedItems] = useState({});
  const [needToKnow, setNeedToKnow] = useState([]);
  const [expandedFAQs, setExpandedFAQs] = useState({});
  const [confirmingArrival, setConfirmingArrival] = useState(false);
  const [arrivalModalVisible, setArrivalModalVisible] = useState(false);
  const insets = useSafeAreaInsets();

  const toggleFAQ = (id) => { setExpandedFAQs((prev) => ({ ...prev, [id]: !prev[id] })); };

  const safeLink = (val) => {
    if (!val) return null;
    if (typeof val === "object") {
      const candidate = val.url || val.link || val.value || val.href || val.download_url || "";
      const s = String(candidate).trim();
      return s && s !== "—" ? s : null;
    }
    const s = String(val).trim();
    return s && s !== "—" && s !== "null" && s !== "undefined" ? s : null;
  };

  const PACKING_LIST = [
    { id: "pack_p1", category: "Personal Items", icon: "🖼️", title: "Family Photos", description: "Printed or digital copies of cherished photos" },
    { id: "pack_p2", category: "Personal Items", icon: "🎁", title: "Family Mementos", description: "Small meaningful keepsakes from home" },
    { id: "pack_p3", category: "Personal Items", icon: "💛", title: "Small Meaningful Items", description: "Personal items that bring comfort and familiarity" },
    { id: "pack_p4", category: "Personal Items", icon: "💍", title: "Jewelry", description: "Keep valuable jewelry secured during travel" },
    { id: "pack_p5", category: "Personal Items", icon: "💎", title: "Valuables", description: "Any other high-value personal belongings" },
    { id: "pack_p6", category: "Personal Items", icon: "📚", title: "Books, Movies, CDs, Records, etc.", description: "Entertainment and media for the journey" },
    { id: "pack_c1", category: "Clothing", icon: "👖", title: "Bottoms", description: "Pants, skirts, shorts, etc." },
    { id: "pack_c2", category: "Clothing", icon: "👕", title: "Tops", description: "Blouses, t-shirts, button-ups, etc." },
    { id: "pack_c3", category: "Clothing", icon: "🌙", title: "Pajamas", description: "Comfortable sleepwear for rest days" },
    { id: "pack_c4", category: "Clothing", icon: "🩱", title: "Swimwear", description: "Bathing suits and swim accessories" },
    { id: "pack_c5", category: "Clothing", icon: "🏃", title: "Athletic Wear", description: "Workout clothes and activewear" },
    { id: "pack_c6", category: "Clothing", icon: "👟", title: "Shoes, Boots, Sandals, etc.", description: "Footwear for different occasions and weather" },
    { id: "pack_d1", category: "Documents", icon: "📋", title: "Immigration Documents", description: "Visas, work permits, and immigration paperwork" },
    { id: "pack_d2", category: "Documents", icon: "🪪", title: "Licenses and Certifications", description: "Driver's license, professional certifications, etc." },
    { id: "pack_d3", category: "Documents", icon: "🛂", title: "Passports and Visas", description: "Valid passports and all required visas" },
    { id: "pack_d4", category: "Documents", icon: "📜", title: "Birth Certificates", description: "Original or certified copies for all family members" },
    { id: "pack_d5", category: "Documents", icon: "💉", title: "Vaccine Records", description: "Immunization records for all family members" },
    { id: "pack_d6", category: "Documents", icon: "📁", title: "Other Civil Documents", description: "Marriage, death, partner agreements, etc." },
    { id: "pack_t1", category: "Technology", icon: "💻", title: "Laptops", description: "Personal and work laptops with cases" },
    { id: "pack_t2", category: "Technology", icon: "🎮", title: "Gaming Systems", description: "Consoles, controllers, and accessories" },
    { id: "pack_t3", category: "Technology", icon: "📱", title: "Cell Phones", description: "Phones and SIM cards for all family members" },
    { id: "pack_t4", category: "Technology", icon: "📟", title: "Tablets", description: "Tablets and e-readers" },
    { id: "pack_t5", category: "Technology", icon: "🔌", title: "Chargers", description: "Charging cables and power banks for all devices" },
    { id: "pack_t6", category: "Technology", icon: "🔋", title: "Adaptors", description: "Power adaptors and voltage converters for the US" },
  ];

  const ALL_CHECKLIST_ITEMS = [...DOCUMENTS_CHECKLIST, ...PACKING_LIST];

  const fName = candidateData?.firstName || candidateData?.First_Name || candidateData?.first_name || userName || "—";
  const lName = candidateData?.lastName || candidateData?.Last_Name || candidateData?.last_name || "—";
  const pName = candidateData?.prefferedName || candidateData?.preferredName || candidateData?.Preferred_Name || candidateData?.preferred_name || "—";
  const emailVal = candidateData?.email || candidateData?.Email || userEmail;
  const altEmailVal = candidateData?.altEmail || candidateData?.Alt_Email || candidateData?.alt_email || candidateData?.Secondary_Email || "—";
  const specialty = candidateData?.professionalSpecialty || candidateData?.Professional_Specialty || candidateData?.specialty || "—";
  const dobVal = candidateData?.dateOfBirth || candidateData?.Date_of_Birth || candidateData?.dob || "—";
  const cName = candidateData?.candidateName || candidateData?.Candidate_Name || candidateData?.candidate_name || `${fName !== "—" ? fName : ""} ${lName !== "—" ? lName : ""}`.trim() || userEmail?.split("@")[0];
  const phoneVal = candidateData?.phone || candidateData?.Phone || candidateData?.mobile || candidateData?.Mobile || "—";
  const conciergeVal = candidateData?.conciergeName || candidateData?.Concierge_Name || candidateData?.concierge || "—";

  useEffect(() => {
    checkConnection();
    const ci = {}; ALL_CHECKLIST_ITEMS.forEach((i) => { ci[i.id] = false; }); setCheckedItems(ci);
    const si = {}; SHOPPING_LIST.categories.forEach((c) => { c.items.forEach((i) => { si[i.id] = false; }); }); setShoppingCheckedItems(si);
    if (candidateData?.needToKnow) {
      const items = []; const ntk = candidateData.needToKnow;
      if (ntk.allergies) items.push({ id: "allergies", title: "Allergies", content: ntk.allergies, icon: "⚠️" });
      if (ntk.medicalConditions) items.push({ id: "medical", title: "Medical Conditions", content: ntk.medicalConditions, icon: "🏥" });
      if (ntk.dietaryRestrictions) items.push({ id: "dietary", title: "Dietary Restrictions", content: ntk.dietaryRestrictions, icon: "🍽️" });
      if (ntk.accessibilityNeeds) items.push({ id: "accessibility", title: "Accessibility Needs", content: ntk.accessibilityNeeds, icon: "♿" });
      if (ntk.specialRequests) items.push({ id: "special", title: "Special Requests", content: ntk.specialRequests, icon: "📝" });
      if (ntk.emergencyContact) { const ec = ntk.emergencyContact; items.push({ id: "emergency", title: "Emergency Contact", content: `Name: ${ec.name || "—"}\nPhone: ${ec.phone || "—"}\nRelationship: ${ec.relationship || "—"}`, icon: "📞" }); }
      if (ntk.visaRequirements) items.push({ id: "visa", title: "Visa Requirements", content: ntk.visaRequirements, icon: "📩" });
      if (ntk.passportInfo) { const pi = ntk.passportInfo; items.push({ id: "passport", title: "Passport Information", content: `Number: ${pi.number || "—"}\nCountry: ${pi.country || "—"}\nExpiry: ${pi.expiryDate || "—"}`, icon: "🛂" }); }
      if (ntk.travelInsurance) items.push({ id: "insurance", title: "Travel Insurance", content: ntk.travelInsurance, icon: "🛡️" });
      setNeedToKnow(items);
    }
  }, [candidateData]);

  const toggleChecklistItem = (id) => { setCheckedItems((prev) => ({ ...prev, [id]: !prev[id] })); };
  const toggleShoppingItem = (id) => { setShoppingCheckedItems((prev) => ({ ...prev, [id]: !prev[id] })); };

  const checkConnection = async () => {
    setLoading(true); 
    if (setConnectionError) setConnectionError(null);
    const conn = await testConnection(); 
    setBackendConnected(conn.success);
    if (conn.success) {
      if (setConnectionError) setConnectionError(null);
      const z = await checkZohoStatus(authToken);
      if (z.sessionExpired) { 
        if (handleSessionExpired) handleSessionExpired(); 
        return; 
      }
      setZohoConnected(z.connected || false);
    } else {
      if (setConnectionError) setConnectionError("Cannot connect to server");
    }
    setLoading(false); 
    setRefreshing(false);
  };

  const handleRefresh = () => { setRefreshing(true); checkConnection(); };
  const handleMenuLogout = () => { setMenuVisible(false); handleLogout(); };

  const doConfirmArrival = async () => {
    setArrivalModalVisible(false);
    setConfirmingArrival(true);
    try {
      const result = await confirmArrival(authToken);
      setConfirmingArrival(false);
      if (result.sessionExpired) { 
        if (handleSessionExpired) handleSessionExpired(); 
        return; 
      }
      if (result.success) {
        showAlert("Arrival Confirmed ✅", "Your arrival has been confirmed and the Infinity Care Partners team has been notified. Welcome to the United States!\n\nYour portal access will expire 48 hours after arrival.", [{ text: "Thank You 🇺🇸" }]);
      } else {
        showAlert("Could Not Confirm", "Something went wrong. Please try again or call ICP directly at +1 615-881-5321.", [{ text: "OK" }]);
      }
    } catch (err) {
      setConfirmingArrival(false);
      showAlert("Error", "Could not confirm arrival. Please try again or call ICP at +1 615-881-5321.");
    }
  };

  const handleConfirmArrival = () => {
    if (Platform.OS === "web") {
      setArrivalModalVisible(true);
    } else {
      showAlert("Confirm Arrival", "Have you successfully arrived in the United States? This will notify the Infinity Care Partners team.", [
        { text: "Cancel", style: "cancel" },
        { text: "Yes, I've Arrived", style: "default", onPress: doConfirmArrival },
      ]);
    }
  };

  const getShoppingProgress = () => {
    let total = 0;
    SHOPPING_LIST.categories.forEach((c) => { total += c.items.length; });
    return Math.round((Object.values(shoppingCheckedItems).filter(Boolean).length / total) * 100);
  };

  const formatDate = (dateStr) => {
    if (!dateStr || dateStr === "—") return "—";
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    } catch { return dateStr; }
  };

  const formatTime = (dateStr) => {
    if (!dateStr || dateStr === "—") return "—";
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
    } catch { return dateStr; }
  };

  const menuItems = [
    { id: "documents", label: "📋 Pre-Flight Information" },
    { id: "flightInfo", label: "✈️ Flight Details" },
    { id: "arrivalInfo", label: "🛬 Arrival Details" },
    { id: "itinerary", label: "🛒 Shopping List" },
    { id: "needToKnow", label: "❓ FAQs" },
    { id: "contactInfo", label: "📞 Contact Page" },
    { id: "logout", label: "🚪 Logout", action: handleMenuLogout },
  ];
  const bottomNavItems = [{ id: "home", label: "Home", icon: "🏠" }, { id: "profile", label: "Profile", icon: "👤" }];

  const renderHomeTab = () => (
    <View style={styles.tabContent}>
      <View style={styles.welcomeCard}>
        <Text style={styles.welcomeTitle}>Welcome to America</Text>
        <View style={styles.welcomeMessageContainer}>
          <Text style={styles.welcomeMessage}>Congratulations on this exciting new chapter in your life! On behalf of Infinity Care Partners, we are thrilled to welcome you as you begin your transition to the United States. We are honored that you have chosen us to support you in achieving your American Dream.</Text>
          <View style={styles.signatureContainer}><Text style={styles.signature}>Kind regards,</Text><Text style={styles.signatureTeam}>The Infinity Care Partners Team</Text></View>
        </View>
      </View>
      <View><Text style={styles.signatureTeam}>Audio Guide</Text></View>
      <View style={styles.audioCard}><AudioPlayer audioFile={require("./welcome.m4a")} /></View>
    </View>
  );

  const renderProfileTab = () => (
    <View style={styles.tabContent}>
      <View style={styles.profileHeader}>
        <View style={styles.profileAvatar}><Text style={styles.profileAvatarText}>{fName.charAt(0).toUpperCase()}</Text></View>
        <View style={styles.profileHeaderInfo}>
          <Text style={styles.profileHeaderName}>{cName}</Text>
          <Text style={styles.profileHeaderEmail}>{emailVal}</Text>
        </View>
      </View>
      <View style={styles.profileSection}>
        <Text style={styles.sectionTitle}>👤 Candidate Information</Text>
        <View style={styles.infoCard}><Text style={styles.infoLabel}>Candidate Name</Text><Text style={styles.infoValue}>{cName}</Text></View>
        <View style={styles.infoRow}>
          <View style={styles.infoHalfCard}><Text style={styles.infoLabel}>First Name</Text><Text style={styles.infoValue}>{fName}</Text></View>
          <View style={styles.infoHalfCard}><Text style={styles.infoLabel}>Last Name</Text><Text style={styles.infoValue}>{lName}</Text></View>
        </View>
        <View style={styles.infoCard}><Text style={styles.infoLabel}>Preferred Name</Text><Text style={styles.infoValue}>{pName}</Text></View>
        <View style={styles.infoCard}><Text style={styles.infoLabel}>Email</Text><Text style={styles.infoValue}>{emailVal}</Text></View>
        <View style={styles.infoCard}><Text style={styles.infoLabel}>Alt Email</Text><Text style={styles.infoValue}>{altEmailVal}</Text></View>
        <View style={styles.infoCard}><Text style={styles.infoLabel}>Professional Specialty</Text><Text style={styles.infoValue}>{specialty}</Text></View>
        <View style={styles.infoCard}><Text style={styles.infoLabel}>Date of Birth</Text><Text style={styles.infoValue}>{dobVal !== "—" ? new Date(dobVal).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }) : "—"}</Text></View>
      </View>
    </View>
  );

  const renderDocumentsTab = () => {
    const importantDocs = DOCUMENTS_CHECKLIST.filter((d) => d.category === "Important Documents");
    const additionalItems = DOCUMENTS_CHECKLIST.filter((d) => d.category === "Additional Items");
    const totalItems = ALL_CHECKLIST_ITEMS.length;
    const completedItems = Object.values(checkedItems).filter(Boolean).length;
    const progressPct = totalItems > 0 ? (completedItems / totalItems) * 100 : 0;
    const leftPacking = PACKING_LIST.filter((i) => ["Personal Items", "Documents"].includes(i.category));
    const rightPacking = PACKING_LIST.filter((i) => ["Clothing", "Technology"].includes(i.category));

    const PackingRow = ({ item }) => (
      <TouchableOpacity style={styles.packingCheckItem} onPress={() => toggleChecklistItem(item.id)} activeOpacity={0.7}>
        <View style={[styles.checkbox, checkedItems[item.id] && styles.checkboxChecked]}>{checkedItems[item.id] && <Text style={styles.checkmark}>✓</Text>}</View>
        <Text style={[styles.packingItemText, checkedItems[item.id] && styles.packingItemChecked]}>{item.title}</Text>
      </TouchableOpacity>
    );
    const PackingCategoryBlock = ({ items }) => {
      const grouped = {}; items.forEach((i) => { if (!grouped[i.category]) grouped[i.category] = []; grouped[i.category].push(i); });
      return Object.entries(grouped).map(([cat, catItems]) => (<View key={cat}><View style={styles.packingCatHeader}><Text style={styles.packingCatIcon}>{catItems[0].icon}</Text><Text style={styles.packingCatTitle}>{cat}</Text></View>{catItems.map((item) => <PackingRow key={item.id} item={item} />)}</View>));
    };
    const ChecklistRow = ({ doc }) => (
      <TouchableOpacity style={styles.checklistItem} onPress={() => toggleChecklistItem(doc.id)} activeOpacity={0.7}>
        <View style={styles.checkboxContainer}><View style={[styles.checkbox, checkedItems[doc.id] && styles.checkboxChecked]}>{checkedItems[doc.id] && <Text style={styles.checkmark}>✓</Text>}</View></View>
        <View style={styles.documentContent}><View style={styles.documentHeader}><Text style={styles.documentIcon}>{doc.icon}</Text><Text style={styles.documentTitle}>{doc.title}</Text></View><Text style={styles.documentDescription}>{doc.description}</Text></View>
      </TouchableOpacity>
    );

    return (
      <View style={styles.tabContent}>
        <View style={styles.progressCard}>
          <Text style={styles.progressTitle}>Pre-Departure Checklist</Text>
          <View style={styles.progressBarContainer}><View style={[styles.progressBar, { width: `${progressPct}%` }]} /></View>
          <Text style={styles.progressText}>{completedItems} of {totalItems} items completed</Text>
          <Text style={styles.progressNote}>Tap any item to check it off.</Text>
        </View>
        <Text style={styles.sectionTitle}>🧳 Packing List</Text>
        <Text style={styles.sectionSubtitle}>Check off items as you pack.</Text>
        <View style={styles.packingCard}>
          <View style={styles.packingCardInner}>
            <View style={styles.packingCardLeft}><PackingCategoryBlock items={leftPacking} /></View>
            <View style={styles.packingCardDivider} />
            <View style={styles.packingCardRight}><PackingCategoryBlock items={rightPacking} /></View>
          </View>
        </View>
        <View style={styles.documentsSection}>
          <Text style={styles.sectionTitle}>📋 Important Documents</Text>
          <Text style={styles.sectionSubtitle}>Carry originals and offline copies.</Text>
          {importantDocs.map((doc) => <ChecklistRow key={doc.id} doc={doc} />)}
        </View>
        <View style={styles.documentsSection}>
          <Text style={styles.sectionTitle}>➕ Additional Items</Text>
          {additionalItems.map((doc) => <ChecklistRow key={doc.id} doc={doc} />)}
        </View>
        <TouchableOpacity style={styles.markAllButton} onPress={() => { const a = {}; ALL_CHECKLIST_ITEMS.forEach((i) => { a[i.id] = true; }); setCheckedItems(a); }}>
          <Text style={styles.markAllButtonText}>✓ Mark All Complete</Text>
        </TouchableOpacity>
      </View>
    );
  };

  const renderNeedToKnowTab = () => (
    <View style={[styles.tabContent, { backgroundColor: "#f3f4f6" }]}>
      <Text style={styles.sectionTitle}>❓ Frequently Asked Questions</Text>
      <Text style={styles.sectionSubtitle}>Important information for your journey</Text>
      {needToKnow.length > 0 && (<><Text style={styles.faqSubsectionTitle}>Your Personal Information</Text>{needToKnow.map((item) => (<View key={item.id} style={styles.needToKnowCard}><View style={styles.needToKnowHeader}><Text style={styles.needToKnowIcon}>{item.icon}</Text><Text style={styles.needToKnowTitle}>{item.title}</Text></View><Text style={styles.needToKnowContent}>{item.content}</Text></View>))}</>)}
      <Text style={styles.faqSubsectionTitle}>General FAQs</Text>
      {FAQ_DATA.map((faq) => (
        <TouchableOpacity key={faq.id} style={styles.faqCard} onPress={() => toggleFAQ(faq.id)} activeOpacity={0.7}>
          <View style={styles.faqHeader}><Text style={styles.faqQuestion}>{faq.question}</Text><Text style={styles.faqIcon}>{expandedFAQs[faq.id] ? "▲" : "▼"}</Text></View>
          {expandedFAQs[faq.id] && (<View style={styles.faqAnswerContainer}><Text style={styles.faqAnswer}>{faq.answer}</Text></View>)}
        </TouchableOpacity>
      ))}
    </View>
  );

  const renderContactInfoTab = () => (
    <View style={styles.tabContent}>
      <Text style={styles.sectionTitle}>📞 Contact Information</Text>
      <Text style={styles.sectionSubtitle}>Infinity Care Partners contact details</Text>
      <View style={styles.contactCard}>
        <View style={styles.contactHeader}><Text style={styles.contactIcon}>🏢</Text><Text style={styles.contactTitle}>Head Office</Text></View>
        <View style={styles.contactDetail}><Text style={styles.contactLabel}>Email</Text><Text style={styles.contactValue}>info@infinitycarepartners.com</Text></View>
        <View style={styles.contactDetail}><Text style={styles.contactLabel}>Nashville Address</Text><Text style={styles.contactValue}>5016 Centennial Blvd 201{"\n"}Nashville, TN 37209{"\n"}Tennessee, United States</Text></View>
        <View style={styles.contactDetail}><Text style={styles.contactLabel}>Nashville Phone</Text><Text style={styles.contactValue}>+1 615-881-5321</Text></View>
        <View style={styles.contactDetail}><Text style={styles.contactLabel}>International Office</Text><Text style={styles.contactValue}>Centenary House, 2nd Floor, Suite 202{"\n"}Ring Road, Westlands{"\n"}Nairobi, Kenya</Text></View>
        <View style={styles.contactDetail}><Text style={styles.contactLabel}>International Phone</Text><Text style={styles.contactValue}>(+254) 728-747-137</Text></View>
      </View>
    </View>
  );

  const renderItineraryTab = () => {
    const allItems = [];
    SHOPPING_LIST.categories.forEach((cat) => { cat.items.forEach((item) => { allItems.push({ ...item, categoryName: cat.name, categoryIcon: cat.icon }); }); });
    const mid = Math.ceil(allItems.length / 2);
    const left = allItems.slice(0, mid);
    const right = allItems.slice(mid);

    return (
      <View style={styles.tabContent}>
        <Text style={styles.sectionTitle}>🛒 Shopping List</Text>
        <View style={styles.fullWidthSection}>
          <Text style={styles.shoppingListIntro}>{SHOPPING_LIST.intro}</Text>
          <View style={styles.progressCard}>
            <Text style={styles.progressTitle}>Shopping List Progress</Text>
            <View style={styles.progressBarContainer}><View style={[styles.progressBar, { width: `${getShoppingProgress()}%`, backgroundColor: "#10b981" }]} /></View>
            <Text style={styles.progressText}>{Object.values(shoppingCheckedItems).filter(Boolean).length} of {allItems.length} items packed</Text>
          </View>
        </View>
        <View style={styles.twoColumnContainer}>
          <View style={styles.leftColumn}>
            {left.map((item, idx) => { const showHeader = idx === 0 || left[idx - 1].categoryName !== item.categoryName; return (<View key={item.id}>{showHeader && (<View style={styles.categoryHeader}><Text style={styles.categoryIcon}>{item.categoryIcon}</Text><Text style={styles.categoryTitle}>{item.categoryName}</Text></View>)}<TouchableOpacity style={styles.shoppingItem} onPress={() => toggleShoppingItem(item.id)}><View style={styles.checkboxContainer}><View style={[styles.checkbox, shoppingCheckedItems[item.id] && styles.checkboxChecked]}>{shoppingCheckedItems[item.id] && <Text style={styles.checkmark}>✓</Text>}</View></View><View style={styles.shoppingItemContent}><Text style={[styles.shoppingItemName, item.essential && styles.essentialItem]}>{item.name}</Text></View></TouchableOpacity></View>); })}
          </View>
          <View style={styles.rightColumn}>
            {right.map((item, idx) => { const showHeader = idx === 0 || right[idx - 1].categoryName !== item.categoryName; return (<View key={item.id}>{showHeader && (<View style={styles.categoryHeader}><Text style={styles.categoryIcon}>{item.categoryIcon}</Text><Text style={styles.categoryTitle}>{item.categoryName}</Text></View>)}<TouchableOpacity style={styles.shoppingItem} onPress={() => toggleShoppingItem(item.id)}><View style={styles.checkboxContainer}><View style={[styles.checkbox, shoppingCheckedItems[item.id] && styles.checkboxChecked]}>{shoppingCheckedItems[item.id] && <Text style={styles.checkmark}>✓</Text>}</View></View><View style={styles.shoppingItemContent}><Text style={[styles.shoppingItemName, item.essential && styles.essentialItem]}>{item.name}</Text></View></TouchableOpacity></View>); })}
          </View>
        </View>
        <TouchableOpacity style={[styles.markAllButton, { backgroundColor: "#10b981", borderColor: "#059669", marginTop: 16 }]} onPress={() => { const a = {}; SHOPPING_LIST.categories.forEach((c) => { c.items.forEach((i) => { a[i.id] = true; }); }); setShoppingCheckedItems(a); }}>
          <Text style={[styles.markAllButtonText, { color: "#fff" }]}>✓ Mark All as Packed</Text>
        </TouchableOpacity>
      </View>
    );
  };

  const renderFlightInfoTab = () => {
    const cd = candidateData || {};
    const DetailRow = ({ label, value }) => {
      const s = safeStr(value);
      return s && s !== "—" ? (<View style={styles.contactDetail}><Text style={styles.contactLabel}>{label}</Text><Text style={styles.contactValue}>{s}</Text></View>) : null;
    };
    const TrackerButton = ({ label, subtitle, url }) => {
      const link = safeLink(url);
      if (!link) return null;
      return (
        <TouchableOpacity style={styles.flightInfoButton} onPress={() => openInAppBrowser(link, label)} activeOpacity={0.8}>
          <Text style={styles.flightInfoButtonIcon}>📡</Text>
          <View style={styles.flightInfoButtonTextContainer}><Text style={styles.flightInfoButtonTitle}>{label}</Text><Text style={styles.flightInfoButtonSubtitle}>{subtitle}</Text></View>
          <Text style={styles.flightInfoButtonArrow}>→</Text>
        </TouchableOpacity>
      );
    };
    const hasFlightInfo = safeStr(cd.scheduleddeparturedate) !== "—" && safeStr(cd.scheduleddeparturedate) !== ""
      || safeStr(cd.scheduledarrivaldate) !== "—" && safeStr(cd.scheduledarrivaldate) !== "";

    return (
      <View style={styles.tabContent}>
        <Text style={styles.sectionTitle}>✈️ Flight Information</Text>
        <Text style={styles.sectionSubtitle}>Your relocation travel details</Text>
        <View style={styles.contactCard}>
          <View style={styles.contactHeader}><Text style={styles.contactIcon}>✈️</Text><Text style={styles.contactTitle}>International Travel</Text></View>
          <View style={styles.contactDetail}><Text style={styles.contactLabel}>Status</Text><Text style={[styles.contactValue, { color: hasFlightInfo ? "#10b981" : "#f59e0b" }]}>{hasFlightInfo ? "Scheduled" : "Not Scheduled"}</Text></View>
          <DetailRow label="Confirmation Number(s)" value={cd.confirmationnumbers} />
        </View>
        <TouchableOpacity style={styles.actionDocButton} onPress={() => openDocument("flight_confirmation", "Flight Confirmation Details")} activeOpacity={0.8} disabled={globalLoading}>
          <Text style={styles.actionDocButtonIcon}>📄</Text>
          <View style={styles.actionDocButtonTextContainer}><Text style={styles.actionDocButtonTitle}>Download / View Flight Details</Text><Text style={styles.actionDocButtonSubtitle}>Save your full flight confirmation document</Text></View>
          <Text style={styles.actionDocButtonArrow}>→</Text>
        </TouchableOpacity>
        {(safeLink(cd.scheduleddeparturedate) || safeLink(cd.departcity) || safeLink(cd.primaryairline) || safeLink(cd.fligtnumber1)) && (
          <View style={styles.contactCard}>
            <View style={styles.contactHeader}><Text style={styles.contactIcon}>🛫</Text><Text style={styles.contactTitle}>Departure Information</Text></View>
            {safeStr(cd.scheduleddeparturedate) && safeStr(cd.scheduleddeparturedate) !== "—" && (<><DetailRow label="Departure Date" value={formatDate(cd.scheduleddeparturedate)} /><DetailRow label="Departure Time" value={formatTime(cd.scheduleddeparturedate)} /></>)}
            <DetailRow label="Departure City / Country" value={cd.departcity} />
            <DetailRow label="Primary Airline" value={cd.primaryairline} />
            <DetailRow label="Flight Number" value={cd.fligtnumber1} />
          </View>
        )}
        <TrackerButton label="Track Primary Airline Flight" subtitle="Tap to open live flight status" url={cd.primaryairlinetrack} />
        {safeLink(cd.layover1location) && (<View style={styles.contactCard}><View style={styles.contactHeader}><Text style={styles.contactIcon}>⏱️</Text><Text style={styles.contactTitle}>Layover 1</Text></View><DetailRow label="Layover Location" value={cd.layover1location} /><DetailRow label="Connecting Flight Number" value={cd.fligtnumber2} /></View>)}
        {safeLink(cd.layover2location) && (<View style={styles.contactCard}><View style={styles.contactHeader}><Text style={styles.contactIcon}>⏱️</Text><Text style={styles.contactTitle}>Layover 2</Text></View><DetailRow label="Layover Location" value={cd.layover2location} /><DetailRow label="Connecting Flight Number" value={cd.fligtnumber3} /></View>)}
        {safeLink(cd.layover3location) && (<View style={styles.contactCard}><View style={styles.contactHeader}><Text style={styles.contactIcon}>⏱️</Text><Text style={styles.contactTitle}>Layover 3</Text></View><DetailRow label="Layover Location" value={cd.layover3location} /><DetailRow label="Connecting Flight Number" value={cd.fligtnumber4} /></View>)}
        {(safeStr(cd.scheduledarrivaldate) && safeStr(cd.scheduledarrivaldate) !== "—" || safeLink(cd.entryport) || safeLink(cd.finalflightnumber)) && (
          <View style={styles.contactCard}>
            <View style={styles.contactHeader}><Text style={styles.contactIcon}>🛬</Text><Text style={styles.contactTitle}>Arrival Information</Text></View>
            {safeStr(cd.scheduledarrivaldate) && safeStr(cd.scheduledarrivaldate) !== "—" && (<><DetailRow label="Arrival Date" value={formatDate(cd.scheduledarrivaldate)} /><DetailRow label="Arrival Time" value={formatTime(cd.scheduledarrivaldate)} /></>)}
            <DetailRow label="Port of Entry (US)" value={cd.entryport} />
            <DetailRow label="Final Flight Airline" value={cd.finalflightairline} />
            <DetailRow label="Final Flight Number" value={cd.finalflightnumber} />
          </View>
        )}
        <TrackerButton label="Track Final Flight" subtitle="Tap to open live flight status" url={cd.flighttracker} />
      </View>
    );
  };

  const renderArrivalInfoTab = () => {
    const cd = candidateData || {};
    const conciergeDisplayVal = safeStr(cd.conciergeName) || "—";
    const DetailRow = ({ label, value }) => {
      const s = safeStr(value);
      return s && s !== "—" ? (
        <View style={styles.contactDetail}>
          <Text style={styles.contactLabel}>{label}</Text>
          <Text style={styles.contactValue}>{s}</Text>
        </View>
      ) : null;
    };

    return (
      <View style={styles.tabContent}>
        <Text style={styles.sectionTitle}>🛬 Arrival Details</Text>
        <Text style={styles.sectionSubtitle}>Your concierge and post-arrival information</Text>
        <View style={styles.contactCard}>
          <View style={styles.contactHeader}>
            <Text style={styles.contactIcon}>👤</Text>
            <Text style={styles.contactTitle}>Your Concierge</Text>
          </View>
          
          <SecureConciergeImage cd={cd} authToken={authToken} conciergeVal={conciergeDisplayVal} />
          
          <View style={styles.contactDetail}>
            <Text style={styles.contactLabel}>Concierge Name</Text>
            <Text style={styles.contactValue}>{conciergeDisplayVal}</Text>
          </View>
          <DetailRow label="Concierge Phone" value={cd.conciergePhone || cd.Concierge_Phone || cd.concierge_phone} />
          <DetailRow label="Concierge Email" value={cd.conciergeEmail || cd.Concierge_Email || cd.concierge_email} />
        </View>
        <TouchableOpacity style={styles.actionDocButton} onPress={() => openDocument("welcome_appointments", "Welcome Appointments")} activeOpacity={0.8} disabled={globalLoading}>
          <Text style={styles.actionDocButtonIcon}>📄</Text>
          <View style={styles.actionDocButtonTextContainer}><Text style={styles.actionDocButtonTitle}>Download / View Welcome Appointments</Text><Text style={styles.actionDocButtonSubtitle}>Save and view your appointment schedule</Text></View>
          <Text style={styles.actionDocButtonArrow}>→</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.confirmArrivalButton} onPress={handleConfirmArrival} disabled={confirmingArrival} activeOpacity={0.8}>
          {confirmingArrival ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <>
              <Text style={styles.confirmArrivalIcon}>✅</Text>
              <View style={styles.confirmArrivalTextContainer}>
                <Text style={styles.confirmArrivalTitle}>Confirm Arrival</Text>
                <Text style={styles.confirmArrivalSubtitle}>Notify ICP team you've arrived in the US</Text>
              </View>
              <Text style={styles.confirmArrivalArrow}>→</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    );
  };

  const renderContent = () => {
    switch (activeTab) {
      case "home": return renderHomeTab();
      case "profile": return renderProfileTab();
      case "documents": return renderDocumentsTab();
      case "needToKnow": return renderNeedToKnowTab();
      case "flightInfo": return renderFlightInfoTab();
      case "arrivalInfo": return renderArrivalInfoTab();
      case "contactInfo": return renderContactInfoTab();
      case "itinerary": return renderItineraryTab();
      default: return renderHomeTab();
    }
  };

  const BOTTOM_NAV_HEIGHT = 60 + Math.max(insets.bottom, 0);

  return (
    <LayoutWrapper>
      <View style={styles.icpHeader}>
        <View style={styles.headerLeft}>
          <Image source={require("./logo.png")} style={styles.logo} resizeMode="contain" />
          <View style={styles.headerTextContainer}>
            <Text style={styles.icpTitle} numberOfLines={1}>Infinity Care Partners</Text>
            <Text style={styles.icpSubtitle} numberOfLines={1}>Candidate Travel Portal</Text>
          </View>
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity onPress={onOpenChat} style={[styles.menuButton, styles.chatButton]}>
            <Text style={styles.menuButtonText}>💬</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setMenuVisible(!menuVisible)} style={styles.menuButton}>
            <Text style={styles.menuButtonText}>☰</Text>
          </TouchableOpacity>
        </View>
      </View>

      <SessionExpiryBanner sessionExpiresAt={sessionExpiresAt} />

      <Modal visible={arrivalModalVisible} transparent animationType="fade" onRequestClose={() => setArrivalModalVisible(false)}>
        <View style={styles.webConfirmOverlay}>
          <View style={styles.webConfirmBox}>
            <Text style={styles.webConfirmTitle}>Confirm Arrival</Text>
            <Text style={styles.webConfirmMessage}>Have you successfully arrived in the United States?{"\n\n"}This will notify the Infinity Care Partners team.</Text>
            <View style={styles.webConfirmButtons}>
              <TouchableOpacity style={styles.webConfirmCancel} onPress={() => setArrivalModalVisible(false)}>
                <Text style={styles.webConfirmCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.webConfirmConfirm} onPress={doConfirmArrival}>
                <Text style={styles.webConfirmConfirmText}>Yes, I've Arrived 🇺🇸</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={menuVisible} transparent animationType="fade" onRequestClose={() => setMenuVisible(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setMenuVisible(false)}>
          <View style={[styles.menuContainer, { marginTop: insets.top + 60 }]}>
            {menuItems.map((item) => (<TouchableOpacity key={item.id} style={styles.menuItem} onPress={() => { setMenuVisible(false); if (item.action) item.action(); else setActiveTab(item.id); }}><Text style={styles.menuItemText}>{item.label}</Text></TouchableOpacity>))}
          </View>
        </TouchableOpacity>
      </Modal>

      <ScrollView
        contentContainerStyle={[styles.dashboardContent, { paddingBottom: BOTTOM_NAV_HEIGHT + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        showsVerticalScrollIndicator={false}
      >
        {!zohoConnected ? (
          <View style={styles.emptyStateContainer}><Text style={styles.emptyStateIcon}>🔗</Text><Text style={styles.emptyStateTitle}>CRM Disconnected</Text><Text style={styles.emptyStateText}>Please contact your administrator.</Text></View>
        ) : loading && !refreshing ? (
          <View style={styles.loadingContainer}><ActivityIndicator size="large" color="#81348d" /><Text style={styles.loadingText}>Loading your portal...</Text></View>
        ) : renderContent()}
      </ScrollView>

      <View style={[styles.bottomNav, { paddingBottom: Math.max(insets.bottom, 8), height: BOTTOM_NAV_HEIGHT }]}>
        {bottomNavItems.map((item) => (
          <TouchableOpacity
            key={item.id}
            style={[styles.bottomNavItem, activeTab === item.id && styles.bottomNavItemActive]}
            onPress={() => setActiveTab(item.id)}
          >
            <Text style={[styles.bottomNavIcon, activeTab === item.id && styles.bottomNavIconActive]}>{item.icon}</Text>
            <Text style={[styles.bottomNavLabel, activeTab === item.id && styles.bottomNavLabelActive]}>{item.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </LayoutWrapper>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f3f4f6" },
  keyboardView: { flex: 1 },
  icpHeader: {
    backgroundColor: "#81348d",
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(0,0,0,0.1)",
    minHeight: 56,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", flex: 1, marginRight: 8 },
  headerRight: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  logo: { width: 36, height: 36, marginRight: 10, flexShrink: 0 },
  headerTextContainer: { flexDirection: "column", flex: 1 },
  icpTitle: { color: "#fff", fontSize: 16, fontWeight: "700", letterSpacing: -0.3 },
  icpSubtitle: { color: "rgba(255,255,255,0.85)", fontSize: 11, marginTop: 1 },
  menuButton: { paddingHorizontal: 10, paddingVertical: 7, backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 8, marginLeft: 6 },
  chatButton: { backgroundColor: "rgba(255,255,255,0.3)" },
  menuButtonText: { color: "#fff", fontSize: 18, fontWeight: "600" },
  backNavButton: { paddingHorizontal: 10, paddingVertical: 6, backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 8, flexShrink: 0 },
  backNavText: { color: "#fff", fontSize: 13, fontWeight: "600" },
  expiryBanner: { backgroundColor: "#fef9c3", borderBottomWidth: 1, borderBottomColor: "#fde68a", paddingVertical: 10, paddingHorizontal: 16, flexDirection: "row", alignItems: "center" },
  expiryBannerUrgent: { backgroundColor: "#fee2e2", borderBottomColor: "#fca5a5" },
  expiryBannerIcon: { fontSize: 16, marginRight: 8 },
  expiryBannerText: { flex: 1, fontSize: 13, color: "#78350f", lineHeight: 18 },
  expiryBannerBold: { fontWeight: "700" },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-start", alignItems: "flex-end" },
  menuContainer: { backgroundColor: "#ffffff", marginRight: 16, borderRadius: 12, padding: 8, width: 220, shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 5 },
  menuItem: { flexDirection: "row", alignItems: "center", padding: 12, borderRadius: 8 },
  menuItemText: { fontSize: 16, color: "#4b5563", fontWeight: "500" },
  webConfirmOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", alignItems: "center", padding: 24 },
  webConfirmBox: { backgroundColor: "#fff", borderRadius: 16, padding: 28, width: "100%", maxWidth: 420, shadowColor: "#000", shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 24, elevation: 10 },
  webConfirmTitle: { fontSize: 20, fontWeight: "700", color: "#1f2937", marginBottom: 12 },
  webConfirmMessage: { fontSize: 15, color: "#4b5563", lineHeight: 22, marginBottom: 24 },
  webConfirmButtons: { flexDirection: "row", gap: 12 },
  webConfirmCancel: { flex: 1, paddingVertical: 14, borderRadius: 10, alignItems: "center", backgroundColor: "#f3f4f6", borderWidth: 1, borderColor: "#e5e7eb" },
  webConfirmCancelText: { fontSize: 15, fontWeight: "600", color: "#374151" },
  webConfirmConfirm: { flex: 1, paddingVertical: 14, borderRadius: 10, alignItems: "center", backgroundColor: "#10b981" },
  webConfirmConfirmText: { fontSize: 15, fontWeight: "600", color: "#fff" },
  loginContent: { flexGrow: 1, padding: 20, justifyContent: "center" },
  loginCard: { backgroundColor: "#fff", borderRadius: 24, padding: 24, shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 12, elevation: 5 },
  loginCardTablet: { maxWidth: 480, alignSelf: "center", width: "100%" },
  welcomeTitle: { fontSize: 26, fontWeight: "700", color: "#81348d", marginBottom: 8, letterSpacing: -0.5 },
  welcomeSubtitle: { fontSize: 15, color: "#6b7280", marginBottom: 24, lineHeight: 22 },
  loginDescription: { fontSize: 14, color: "#6b7280", marginBottom: 8 },
  userEmail: { fontSize: 14, color: "#81348d", fontWeight: "600", marginBottom: 8, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: "#eff6ff", borderRadius: 8, alignSelf: "flex-start" },
  emailHint: { fontSize: 12, color: "#9ca3af", marginBottom: 20, fontStyle: "italic" },
  inputContainer: { marginBottom: 20 },
  inputLabel: { fontSize: 14, fontWeight: "600", color: "#374151", marginBottom: 6 },
  input: { backgroundColor: "#f9fafb", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, fontSize: 15, borderWidth: 1, borderColor: "#e5e7eb" },
  otpInput: { backgroundColor: "#f9fafb", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, fontSize: 24, fontWeight: "700", textAlign: "center", letterSpacing: 8, borderWidth: 1, borderColor: "#e5e7eb", fontFamily: Platform.OS === "ios" ? "Courier" : "monospace" },
  primaryButton: { backgroundColor: "#81348d", paddingVertical: 16, borderRadius: 12, alignItems: "center", marginBottom: 12 },
  purpleButton: { backgroundColor: "#81348d" },
  primaryButtonText: { color: "#fff", fontSize: 16, fontWeight: "600" },
  buttonDisabled: { opacity: 0.6 },
  securityNote: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: "#f0f0f0", alignItems: "center" },
  securityNoteText: { fontSize: 13, color: "#6b7280" },
  timerContainer: { alignItems: "center", marginBottom: 24 },
  timerBox: { backgroundColor: "#f3f4f6", paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, alignItems: "center" },
  timerLabel: { fontSize: 12, color: "#6b7280", marginBottom: 4 },
  timerValue: { fontSize: 24, fontWeight: "700", color: "#6a8fcc", fontFamily: Platform.OS === "ios" ? "Courier" : "monospace" },
  timerUrgent: { color: "#dc2626" },
  resendButton: { paddingVertical: 12, alignItems: "center" },
  resendButtonText: { color: "#2563eb", fontSize: 14, fontWeight: "600" },
  footer: { marginTop: 24, alignItems: "center" },
  footerText: { fontSize: 12, color: "#9ca3af", marginBottom: 4 },
  footerSubtext: { fontSize: 11, color: "#d1d5db" },
  dashboardContent: { padding: 16 },
  tabContent: { flex: 1 },
  welcomeCard: { backgroundColor: "#fff", borderRadius: 24, padding: 24, marginBottom: 16, shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 3 },
  welcomeMessageContainer: { marginBottom: 8 },
  welcomeMessage: { fontSize: 15, color: "#4b5563", lineHeight: 24, marginBottom: 16 },
  signatureContainer: { marginTop: 8 },
  signature: { fontSize: 15, color: "#6b7280", marginBottom: 4 },
  signatureTeam: { fontSize: 17, fontWeight: "600", color: "#81348d" },
  audioCard: { backgroundColor: "#fff", borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 16, shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 4, elevation: 2, borderWidth: 1, borderColor: "#e5e7eb" },
  audioBar: { flexDirection: "row", alignItems: "center", gap: 4 },
  audioIconBtn: { padding: 6 },
  audioCtrlIcon: { fontSize: 22, color: "#1f2937" },
  audioCtrlDisabled: { color: "#d1d5db" },
  audioTimeLabel: { fontSize: 11, color: "#4b5563", marginHorizontal: 4, minWidth: 80, fontVariant: ["tabular-nums"], fontFamily: Platform.OS === "ios" ? "Courier" : "monospace" },
  audioProgressTrack: { flex: 1, height: 28, justifyContent: "center", position: "relative" },
  audioProgressBg: { height: 4, backgroundColor: "#e5e7eb", borderRadius: 2, overflow: "hidden" },
  audioProgressFill: { height: "100%", backgroundColor: "#81348d", borderRadius: 2 },
  audioThumb: { position: "absolute", top: "50%", width: 12, height: 12, borderRadius: 6, backgroundColor: "#81348d", marginTop: -6, marginLeft: -6 },
  audioVolumeIcon: { fontSize: 18, color: "#6b7280", marginLeft: 4 },
  progressCard: { backgroundColor: "#fff", padding: 20, borderRadius: 16, marginBottom: 20, borderWidth: 1, borderColor: "#e5e7eb" },
  progressTitle: { fontSize: 17, fontWeight: "700", color: "#1f2937", marginBottom: 12 },
  progressBarContainer: { height: 8, backgroundColor: "#f3f4f6", borderRadius: 4, marginBottom: 8, overflow: "hidden" },
  progressBar: { height: "100%", backgroundColor: "#81348d", borderRadius: 4 },
  progressText: { fontSize: 14, color: "#4b5563", fontWeight: "500", marginBottom: 4 },
  progressNote: { fontSize: 12, color: "#6b7280", fontStyle: "italic" },
  documentsSection: { marginBottom: 24 },
  sectionTitle: { fontSize: 19, fontWeight: "700", color: "#1f2937", marginBottom: 4 },
  sectionSubtitle: { fontSize: 13, color: "#6b7280", marginBottom: 16 },
  faqSubsectionTitle: { fontSize: 15, fontWeight: "700", color: "#374151", marginTop: 16, marginBottom: 8 },
  checklistItem: { flexDirection: "row", backgroundColor: "#fff", padding: 14, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: "#e5e7eb" },
  checkboxContainer: { marginRight: 12 },
  checkbox: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: "#d1d5db", backgroundColor: "#fff", justifyContent: "center", alignItems: "center" },
  checkboxChecked: { backgroundColor: "#81348d", borderColor: "#81348d" },
  checkmark: { color: "#fff", fontSize: 14, fontWeight: "600" },
  documentContent: { flex: 1 },
  documentHeader: { flexDirection: "row", alignItems: "center", marginBottom: 4 },
  documentIcon: { fontSize: 18, marginRight: 8 },
  documentTitle: { fontSize: 15, fontWeight: "600", color: "#1f2937", flex: 1 },
  documentDescription: { fontSize: 13, color: "#6b7280", lineHeight: 18 },
  markAllButton: { backgroundColor: "#f3f4f6", paddingVertical: 14, borderRadius: 12, alignItems: "center", marginBottom: 20, borderWidth: 1, borderColor: "#e5e7eb" },
  markAllButtonText: { fontSize: 15, fontWeight: "600", color: "#81348d" },
  packingCard: { backgroundColor: "#fff", borderRadius: 12, borderWidth: 1, borderColor: "#e5e7eb", marginBottom: 16, overflow: "hidden" },
  packingCardInner: { flexDirection: "row" },
  packingCardLeft: { flex: 1, padding: 10 },
  packingCardRight: { flex: 1, padding: 10 },
  packingCardDivider: { width: 1, backgroundColor: "#e5e7eb" },
  packingCatHeader: { flexDirection: "row", alignItems: "center", paddingBottom: 6, marginBottom: 4, marginTop: 8, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" },
  packingCatIcon: { fontSize: 13, marginRight: 5 },
  packingCatTitle: { fontSize: 11, fontWeight: "700", color: "#81348d", textTransform: "uppercase", letterSpacing: 0.4 },
  packingCheckItem: { flexDirection: "row", alignItems: "center", paddingVertical: 5, paddingHorizontal: 2 },
  packingItemText: { flex: 1, fontSize: 12, color: "#374151", marginLeft: 7, lineHeight: 17 },
  packingItemChecked: { color: "#9ca3af", textDecorationLine: "line-through" },
  needToKnowCard: { backgroundColor: "#f9fafb", padding: 16, borderRadius: 12, marginBottom: 12, borderWidth: 1, borderColor: "#e5e7eb", borderLeftWidth: 4, borderLeftColor: "#81348d" },
  needToKnowHeader: { flexDirection: "row", alignItems: "center", marginBottom: 8 },
  needToKnowIcon: { fontSize: 20, marginRight: 8 },
  needToKnowTitle: { fontSize: 15, fontWeight: "600", color: "#1f2937" },
  needToKnowContent: { fontSize: 14, color: "#4b5563", lineHeight: 20 },
  actionDocButton: { backgroundColor: "#81348d", borderRadius: 12, padding: 16, marginBottom: 16, flexDirection: "row", alignItems: "center", shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.12, shadowRadius: 4, elevation: 3 },
  actionDocButtonIcon: { fontSize: 26, marginRight: 12 },
  actionDocButtonTextContainer: { flex: 1 },
  actionDocButtonTitle: { fontSize: 15, fontWeight: "700", color: "#fff", marginBottom: 2 },
  actionDocButtonSubtitle: { fontSize: 11, color: "rgba(255,255,255,0.85)" },
  actionDocButtonArrow: { fontSize: 18, color: "#fff", fontWeight: "600" },
  flightInfoButton: { backgroundColor: "#6a8fcc", borderRadius: 12, padding: 16, marginBottom: 20, flexDirection: "row", alignItems: "center", shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4, elevation: 3 },
  flightInfoButtonIcon: { fontSize: 28, marginRight: 12 },
  flightInfoButtonTextContainer: { flex: 1 },
  flightInfoButtonTitle: { fontSize: 15, fontWeight: "700", color: "#fff", marginBottom: 2 },
  flightInfoButtonSubtitle: { fontSize: 11, color: "rgba(255,255,255,0.8)" },
  flightInfoButtonArrow: { fontSize: 18, color: "#fff", fontWeight: "600" },
  confirmArrivalButton: { backgroundColor: "#10b981", borderRadius: 12, padding: 16, marginBottom: 16, flexDirection: "row", alignItems: "center", shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4, elevation: 3 },
  confirmArrivalIcon: { fontSize: 26, marginRight: 12 },
  confirmArrivalTextContainer: { flex: 1 },
  confirmArrivalTitle: { fontSize: 15, fontWeight: "700", color: "#fff", marginBottom: 2 },
  confirmArrivalSubtitle: { fontSize: 11, color: "rgba(255,255,255,0.9)" },
  confirmArrivalArrow: { fontSize: 18, color: "#fff", fontWeight: "600" },
  contactCard: { padding: 16, borderRadius: 12, marginBottom: 12, borderWidth: 1, borderColor: "#e5e7eb", backgroundColor: "#fff" },
  contactHeader: { flexDirection: "row", alignItems: "center", marginBottom: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" },
  contactIcon: { fontSize: 20, marginRight: 8 },
  contactTitle: { fontSize: 15, fontWeight: "600", color: "#1f2937" },
  contactDetail: { marginBottom: 10 },
  contactLabel: { fontSize: 12, color: "#6b7280", marginBottom: 2 },
  contactValue: { fontSize: 14, color: "#1f2937", fontWeight: "500" },
  twoColumnContainer: { flexDirection: "row", justifyContent: "space-between", width: "100%", marginBottom: 8 },
  leftColumn: { flex: 1, marginRight: 10 },
  rightColumn: { flex: 1, marginLeft: 10 },
  shoppingListIntro: { fontSize: 12, color: "#4b5563", lineHeight: 16, backgroundColor: "#f8fafc", padding: 12, borderRadius: 8, marginBottom: 12, borderWidth: 1, borderColor: "#e5e7eb" },
  categoryHeader: { flexDirection: "row", alignItems: "center", marginTop: 12, marginBottom: 8, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" },
  categoryIcon: { fontSize: 14, marginRight: 6 },
  categoryTitle: { fontSize: 13, fontWeight: "700", color: "#81348d" },
  shoppingItem: { flexDirection: "row", alignItems: "center", paddingVertical: 8, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" },
  shoppingItemContent: { flex: 1 },
  shoppingItemName: { fontSize: 12, color: "#1f2937" },
  essentialItem: { fontWeight: "600", color: "#6a8fcc" },
  profileHeader: { flexDirection: "row", alignItems: "center", padding: 20, backgroundColor: "#fff", borderRadius: 16, marginBottom: 20, borderWidth: 1, borderColor: "#e5e7eb" },
  profileAvatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: "#81348d", justifyContent: "center", alignItems: "center", marginRight: 14 },
  profileAvatarText: { fontSize: 24, fontWeight: "600", color: "#fff" },
  profileHeaderInfo: { flex: 1 },
  profileHeaderName: { fontSize: 18, fontWeight: "700", color: "#1f2937", marginBottom: 4 },
  profileHeaderEmail: { fontSize: 13, color: "#6b7280" },
  profileSection: { marginBottom: 24 },
  infoCard: { backgroundColor: "#fff", padding: 14, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: "#e5e7eb" },
  infoRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  infoHalfCard: { flex: 1, backgroundColor: "#fff", padding: 14, borderRadius: 12, marginHorizontal: 4, borderWidth: 1, borderColor: "#e5e7eb" },
  infoLabel: { fontSize: 11, color: "#6b7280", marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.5 },
  infoValue: { fontSize: 15, color: "#1f2937", fontWeight: "500" },
  bottomNav: {
    flexDirection: "row",
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
    paddingHorizontal: 16,
    paddingTop: 8,
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 8,
  },
  bottomNavItem: { flex: 1, alignItems: "center", paddingVertical: 6, borderRadius: 8 },
  bottomNavItemActive: { backgroundColor: "#f3e8ff" },
  bottomNavIcon: { fontSize: 22, marginBottom: 2, color: "#6b7280" },
  bottomNavIconActive: { color: "#81348d" },
  bottomNavLabel: { fontSize: 11, color: "#6b7280", fontWeight: "500" },
  bottomNavLabelActive: { color: "#81348d", fontWeight: "600" },
  conciergeImageContainer: { alignItems: "center", marginBottom: 16 },
  conciergeImage: { width: 100, height: 100, borderRadius: 50, borderWidth: 3, borderColor: "#81348d" },
  conciergeImagePlaceholder: { width: 100, height: 100, borderRadius: 50, backgroundColor: "#e9d5f0", justifyContent: "center", alignItems: "center", alignSelf: "center", marginBottom: 16, borderWidth: 3, borderColor: "#81348d" },
  conciergeImagePlaceholderText: { fontSize: 38, fontWeight: "700", color: "#81348d" },
  chatContainer: { flex: 1, backgroundColor: "#f3f4f6" },
  chatHeader: { backgroundColor: "#81348d", paddingHorizontal: 16, paddingVertical: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 52 },
  chatCloseButton: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 8, width: 70 },
  chatCloseText: { color: "#fff", fontSize: 14, fontWeight: "600" },
  chatHeaderTitle: { flexDirection: "row", alignItems: "center" },
  chatHeaderIcon: { fontSize: 20, marginRight: 8 },
  chatHeaderText: { color: "#fff", fontSize: 16, fontWeight: "600" },
  chatHeaderPlaceholder: { width: 70 },
  chatMessages: { flex: 1 },
  chatMessagesContent: { padding: 16 },
  messageRow: { flexDirection: "row", marginBottom: 16, alignItems: "flex-end" },
  userMessageRow: { justifyContent: "flex-end" },
  botMessageRow: { justifyContent: "flex-start" },
  botAvatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: "#81348d", justifyContent: "center", alignItems: "center", marginRight: 8 },
  botAvatarText: { fontSize: 18 },
  messageBubble: { maxWidth: "75%", padding: 12, borderRadius: 16 },
  userBubble: { backgroundColor: "#6a8fcc", borderBottomRightRadius: 4 },
  botBubble: { backgroundColor: "#fff", borderBottomLeftRadius: 4, borderWidth: 1, borderColor: "#e5e7eb" },
  loadingBubble: { padding: 16 },
  messageText: { fontSize: 14, color: "#1f2937", lineHeight: 20 },
  userMessageText: { color: "#fff" },
  messageTime: { fontSize: 10, color: "#9ca3af", marginTop: 4, alignSelf: "flex-end" },
  userMessageTime: { color: "rgba(255,255,255,0.7)" },
  chatInputContainer: { flexDirection: "row", padding: 12, backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#e5e7eb" },
  chatInput: { flex: 1, backgroundColor: "#f9fafb", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 8, fontSize: 14, maxHeight: 100, borderWidth: 1, borderColor: "#e5e7eb" },
  chatSendButton: { backgroundColor: "#81348d", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 8, marginLeft: 8, justifyContent: "center" },
  chatSendButtonDisabled: { backgroundColor: "#9ca3af" },
  chatSendButtonText: { color: "#fff", fontSize: 14, fontWeight: "600" },
  emptyStateContainer: { backgroundColor: "#fff", padding: 40, borderRadius: 20, alignItems: "center", borderWidth: 1, borderColor: "#e5e7eb", borderStyle: "dashed" },
  emptyStateIcon: { fontSize: 48, marginBottom: 16 },
  emptyStateTitle: { fontSize: 20, fontWeight: "700", color: "#1f2937", marginBottom: 8 },
  emptyStateText: { fontSize: 14, color: "#6b7280", textAlign: "center", marginBottom: 24, lineHeight: 20 },
  loadingContainer: { padding: 40, alignItems: "center" },
  loadingText: { marginTop: 16, fontSize: 15, color: "#6b7280" },
  fullWidthSection: { width: "100%", marginBottom: 24 },
  faqCard: { backgroundColor: "#f3f4f6", borderRadius: 12, marginBottom: 10, padding: 16, borderWidth: 1, borderColor: "#e5e7eb" },
  faqHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  faqQuestion: { flex: 1, fontSize: 14, fontWeight: "600", color: "#1f2937", paddingRight: 12 },
  faqIcon: { fontSize: 13, color: "#81348d", fontWeight: "600" },
  faqAnswerContainer: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: "#e5e7eb" },
  faqAnswer: { fontSize: 14, color: "#4b5563", lineHeight: 20 },
  webViewHeader: { backgroundColor: "#6a8fcc", paddingHorizontal: 16, paddingVertical: 12, flexDirection: "row", alignItems: "center" },
  webViewCloseButton: { backgroundColor: "rgba(255,255,255,0.2)", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, marginRight: 16 },
  webViewCloseText: { color: "#fff", fontWeight: "600", fontSize: 14 },
  webViewTitleContainer: { flex: 1, marginRight: 12 },
  webViewTitle: { color: "#fff", fontSize: 16, fontWeight: "600" },
  webViewActionButtonTextBased: { backgroundColor: "rgba(255,255,255,0.2)", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  webViewActionTextBased: { color: "#fff", fontWeight: "600", fontSize: 13 },
  webViewLoader: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff' },
  webViewLoaderText: { marginTop: 12, color: "#1f2937", fontWeight: "600" },
  docErrorContainer: { flex: 1, justifyContent: "center", alignItems: "center", padding: 32 },
  docErrorIcon: { fontSize: 50, marginBottom: 16 },
  docErrorTitle: { fontSize: 20, fontWeight: "bold", color: "#333", marginBottom: 20 },
  docErrorRetryButton: { backgroundColor: "#81348d", paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
  docErrorRetryText: { color: "#fff", fontWeight: "bold" },
  webView: { flex: 1 },
});