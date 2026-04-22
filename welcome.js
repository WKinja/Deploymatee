// app/welcome.js
import React, { useEffect, useMemo, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  RefreshControl,
  Alert,
} from "react-native";
import * as SecureStore from "expo-secure-store";
import { useRouter } from "expo-router";

const API_BASE = "http://0.0.0.0:4000";

export default function WelcomePage() {
  const router = useRouter();
  const [openMenu, setOpenMenu] = useState(false);
  
  const [who, setWho] = useState({ 
    displayName: "", 
    email: "", 
    username: "", 
    id: "", 
    phoneNumber: "" 
  });
  const [employer, setEmployer] = useState({
    id: "",
    employerName: "",
    employerState: "",
    employerAddress: "",
    employerEmail: "",
    employerContact: "",
  });

  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [activeBottomTab, setActiveBottomTab] = useState("home");

  const menuItems = useMemo(
    () => [
      { label: "Welcome", route: "/welcome" },
      { label: "Flights", route: "/flights" },
      { label: "Documents", route: "/documents" },
      { label: "Layovers", route: "/layovers" },
      { label: "Reminders", route: "/reminders" },
      { label: "Concierge", route: "/concierge" },
    ],
    []
  );

  async function safeJson(res) {
    const text = await res.text();
    try {
      return text ? JSON.parse(text) : {};
    } catch {
      return { message: text || "Unexpected server response." };
    }
  }

  const requireTokenOrLogout = useCallback(async () => {
    const token = await SecureStore.getItemAsync("AUTH_TOKEN");
    if (!token) {
      setStatusMsg("Session expired. Please log in again.");
      router.replace("/");
      return null;
    }
    return token;
  }, [router]);

  const loadEverything = useCallback(async () => {
    setLoading(true);
    setStatusMsg("");
    setActiveBottomTab("home");

    try {
      const token = await requireTokenOrLogout();
      if (!token) return;

      // 1) Fetch logged-in user from backend (/api/me)
      try {
        const res = await fetch(`${API_BASE}/api/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await safeJson(res);

        if (res.ok && data?.user) {
          const u = data.user;
          setWho({
            displayName: u.displayName || "",
            email: u.email || "",
            username: u.username || "",
            id: u.id || "",
            phoneNumber: u.phoneNumber || u.Phone_number || "",
          });

          // Store in SecureStore for cache
          await SecureStore.setItemAsync("USER_DISPLAY", u.displayName || "");
          await SecureStore.setItemAsync("USER_EMAIL", u.email || "");
          await SecureStore.setItemAsync("USER_USERNAME", u.username || "");
          await SecureStore.setItemAsync("USER_ID", u.id || "");
        } else if (!res.ok) {
          setStatusMsg(data?.message || "Failed to load user profile.");
          if (res.status === 401) {
            await SecureStore.deleteItemAsync("AUTH_TOKEN");
            router.replace("/");
            return;
          }
        }
      } catch {
        // ignore (offline / server down)
      }

      // 2) Fetch Employer doc
      try {
        const res = await fetch(`${API_BASE}/api/employer`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await safeJson(res);

        if (res.ok && data?.employer) {
          const e = data.employer;
          setEmployer({
            id: e.id || e.$id || "",
            employerName: e.employerName || "",
            employerState: e.employerState || "",
            employerAddress: e.employerAddress || e.employerAddr || "",
            employerEmail: e.employerEmail || "",
            employerContact: e.employerContact || "",
          });
        } else if (!res.ok) {
          const msg =
            data?.message ||
            (res.status === 404
              ? "No employer row found for your account."
              : "Failed to load employer info.");
          setStatusMsg(msg);
        }
      } catch {
        // ignore
      }
    } finally {
      setLoading(false);
    }
  }, [requireTokenOrLogout, router]);

  useEffect(() => {
    loadEverything();
  }, [loadEverything]);

  const onLogout = async () => {
    await SecureStore.deleteItemAsync("AUTH_TOKEN");
    await SecureStore.deleteItemAsync("USER_DISPLAY");
    await SecureStore.deleteItemAsync("USER_EMAIL");
    await SecureStore.deleteItemAsync("USER_USERNAME");
    await SecureStore.deleteItemAsync("USER_ID");
    await SecureStore.deleteItemAsync("TEMP_TOKEN");
    router.replace("/");
  };

  const go = (route) => {
    setOpenMenu(false);
    router.replace(route);
  };

  const handleHomePress = () => {
    setActiveBottomTab("home");
    loadEverything();
  };

  const handleProfilePress = () => {
    setActiveBottomTab("profile");
    router.push("/profile"); // Navigate to profile page for editing
  };

  const Field = ({ label, value }) => {
    const v = String(value || "").trim();
    return (
      <View style={styles.fieldRow}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <Text style={styles.fieldValue}>{v.length ? v : "—"}</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.screen}>
      {/* Topnav */}
      <View style={styles.topbar}>
        <View style={styles.brand}>
          <View style={styles.logoWrap}>
            <Text style={styles.logoMark}>∞</Text>
          </View>

          <View style={{ flexShrink: 1 }}>
            <Text style={styles.brandTitle}>Infinity Care Travel</Text>
            <Text style={styles.brandSub}>Welcome</Text>
          </View>
        </View>

        <View style={styles.topbarRight}>
          <TouchableOpacity 
            style={styles.menuBtn} 
            onPress={() => setOpenMenu(s => !s)}
          >
            <Text style={styles.menuBtnText}>☰</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Menu dropdown */}
      {openMenu && (
        <View style={styles.menu}>
          {menuItems.map((m) => (
            <TouchableOpacity 
              key={m.label} 
              style={styles.menuItem} 
              onPress={() => go(m.route)}
            >
              <Text style={styles.menuItemText}>{m.label}</Text>
            </TouchableOpacity>
          ))}
          <View style={styles.menuDivider} />
          <TouchableOpacity style={styles.menuItem} onPress={onLogout}>
            <Text style={[styles.menuItemText, { color: "#b00020" }]}>Logout</Text>
          </TouchableOpacity>
        </View>
      )}

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={loadEverything} />
        }
        keyboardShouldPersistTaps="handled"
      >
        {/* Welcome / Logged in card */}
        <View style={styles.card}>
          <Text style={styles.h1}>Welcome Back</Text>

          <Text style={styles.p}>
            You are logged in as:{" "}
            <Text style={styles.strong}>
              {who.displayName || who.username || who.email || "User"}
            </Text>
          </Text>

          {!!who.displayName && (
            <Text style={styles.p}>Display Name: {who.displayName}</Text>
          )}
          {!!who.username && (
            <Text style={styles.p}>Username: {who.username}</Text>
          )}
          {!!who.email && <Text style={styles.p}>Email: {who.email}</Text>}
          {!!who.phoneNumber && (
            <Text style={styles.p}>Phone: {who.phoneNumber}</Text>
          )}
          {!!who.id && (
            <Text style={styles.p}>User ID: {who.id.substring(0, 8)}...</Text>
          )}

          {!!statusMsg && <Text style={styles.notice}>{statusMsg}</Text>}

          <Text style={styles.small}>
            Pull down to refresh or tap the Home button to reload.
          </Text>
        </View>

        {/* Employer info */}
        <View style={styles.card}>
          <Text style={styles.h2}>Employer Information</Text>

          <View style={styles.section}>
            <Field label="Employer Name" value={employer.employerName} />
            <Field label="Employer State" value={employer.employerState} />
            <Field label="Employer Address" value={employer.employerAddress} />
            <Field label="Employer Email" value={employer.employerEmail} />
            <Field label="Employer Contact" value={employer.employerContact} />
          </View>

          {!!employer.id && (
            <Text style={styles.small}>Employer ID: {employer.id.substring(0, 8)}...</Text>
          )}
        </View>

        <View style={styles.footerSpace} />
      </ScrollView>

      {/* Static Bottom Navigation Bar */}
      <View style={styles.bottomNav}>
        <TouchableOpacity 
          style={[
            styles.bottomNavItem, 
            activeBottomTab === "home" && styles.bottomNavItemActive
          ]}
          onPress={handleHomePress}
          disabled={loading}
        >
          <Text style={[
            styles.bottomNavIcon,
            activeBottomTab === "home" && styles.bottomNavIconActive
          ]}>
            🏠
          </Text>
          <Text style={[
            styles.bottomNavText,
            activeBottomTab === "home" && styles.bottomNavTextActive
          ]}>
            Home
          </Text>
        </TouchableOpacity>
        
        <TouchableOpacity 
          style={[
            styles.bottomNavItem, 
            activeBottomTab === "profile" && styles.bottomNavItemActive
          ]}
          onPress={handleProfilePress}
        >
          <Text style={[
            styles.bottomNavIcon,
            activeBottomTab === "profile" && styles.bottomNavIconActive
          ]}>
            👤
          </Text>
          <Text style={[
            styles.bottomNavText,
            activeBottomTab === "profile" && styles.bottomNavTextActive
          ]}>
            Profile
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { 
    flex: 1, 
    backgroundColor: "#fff" 
  },

  topbar: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
    zIndex: 10,
  },

  brand: { 
    flexDirection: "row", 
    alignItems: "center", 
    gap: 12, 
    flexShrink: 1 
  },

  logoWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#eee",
    backgroundColor: "#fafafa",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },

  logoMark: { 
    fontSize: 18, 
    fontWeight: "900", 
    color: "#111" 
  },

  brandTitle: { 
    fontWeight: "900", 
    color: "#111", 
    fontSize: 14 
  },
  brandSub: { 
    marginTop: 2, 
    fontSize: 12, 
    color: "#666" 
  },

  topbarRight: { 
    flexDirection: "row", 
    alignItems: "center",
  },

  menuBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#eee",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
  },

  menuBtnText: { 
    fontSize: 18, 
    color: "#111", 
    fontWeight: "900" 
  },

  menu: {
    position: "absolute",
    right: 18,
    top: 70,
    width: 220,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#eee",
    borderRadius: 12,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 10 },
    elevation: 5,
    zIndex: 999,
  },

  menuItem: { 
    paddingVertical: 12, 
    paddingHorizontal: 14 
  },
  menuItemText: { 
    fontWeight: "800", 
    color: "#111" 
  },
  menuDivider: { 
    height: 1, 
    backgroundColor: "#eee" 
  },

  container: {
    flexGrow: 1,
    paddingHorizontal: 18,
    paddingTop: 22,
    paddingBottom: 80,
    maxWidth: 980,
    alignSelf: "center",
    width: "100%",
  },

  card: {
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: "#eee",
    backgroundColor: "#fff",
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 3,
    marginBottom: 14,
  },

  h1: { 
    fontSize: 22, 
    fontWeight: "900", 
    color: "#111" 
  },
  h2: { 
    fontSize: 16, 
    fontWeight: "900", 
    color: "#111" 
  },

  p: { 
    marginTop: 10, 
    color: "#222", 
    fontSize: 14, 
    lineHeight: 20 
  },
  strong: { 
    fontWeight: "900" 
  },

  notice: {
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#eee",
    backgroundColor: "#fafafa",
    color: "#222",
    fontSize: 13,
    lineHeight: 18,
  },

  small: { 
    marginTop: 12, 
    fontSize: 12, 
    color: "#777", 
    lineHeight: 18 
  },

  section: { 
    marginTop: 10 
  },

  fieldRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#f0f0f0",
  },
  fieldLabel: { 
    fontSize: 12, 
    color: "#666", 
    fontWeight: "800" 
  },
  fieldValue: { 
    fontSize: 14, 
    color: "#111", 
    fontWeight: "700", 
    flex: 1 
  },

  footerSpace: { 
    height: 18 
  },

  // Bottom Navigation Bar Styles
  bottomNav: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: "#eee",
    paddingHorizontal: 10,
    paddingVertical: 8,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -3 },
    elevation: 10,
    zIndex: 100,
  },

  bottomNavItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: 10,
    marginHorizontal: 5,
  },

  bottomNavItemActive: {
    backgroundColor: "#f8fafc",
  },

  bottomNavIcon: {
    fontSize: 20,
    marginBottom: 4,
    color: "#6b7280",
  },

  bottomNavIconActive: {
    color: "#111827",
  },

  bottomNavText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#6b7280",
    textAlign: "center",
  },

  bottomNavTextActive: {
    color: "#111827",
    fontWeight: "700",
  },
});