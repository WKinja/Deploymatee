// app/profile.js
import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TouchableWithoutFeedback,
  Keyboard,
  SafeAreaView,
  ActivityIndicator,
  Image,
} from "react-native";
import * as SecureStore from "expo-secure-store";
import { useRouter } from "expo-router";
import * as ImagePicker from 'expo-image-picker';

const API_BASE = "http://0.0.0.0:4000";

async function safeJson(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { message: text || "Unexpected server response." };
  }
}

export default function ProfilePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editValue, setEditValue] = useState("");
  const [profileImage, setProfileImage] = useState(null);

  const [user, setUser] = useState({
    displayName: "",
    email: "",
    username: "",
    id: "",
    phoneNumber: "",
    profileImage: "",
  });

  useEffect(() => {
    loadProfileData();
  }, []);

  const loadProfileData = async () => {
    try {
      setLoading(true);
      const token = await SecureStore.getItemAsync("AUTH_TOKEN");
      if (!token) {
        Alert.alert("Session Expired", "Please login again.");
        router.replace("/");
        return;
      }

      console.log("Loading profile data...");
      const userRes = await fetch(`${API_BASE}/api/me`, {
        headers: { 
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
      });

      if (userRes.ok) {
        const userData = await safeJson(userRes);
        console.log("User data received:", userData);
        
        if (userData.user) {
          const userInfo = {
            displayName: userData.user.displayName || "",
            email: userData.user.email || "",
            username: userData.user.username || "",
            id: userData.user.id || "",
            phoneNumber: userData.user.Phone_number || "", // Only use Phone_number
            profileImage: userData.user.profileImage || userData.user.avatar || "",
          };
          setUser(userInfo);
          
          // Set profile image if exists
          if (userInfo.profileImage) {
            setProfileImage(userInfo.profileImage);
          }
          
          console.log("User state set:", userInfo);
        }
      } else {
        const errorData = await safeJson(userRes);
        console.error("Failed to load user data:", errorData);
      }

    } catch (error) {
      console.error("Error loading profile:", error);
      Alert.alert("Error", "Failed to load profile data.");
    } finally {
      setLoading(false);
    }
  };

  // Function to pick profile image
  const pickProfileImage = async () => {
    try {
      // Request permissions
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission required', 'Sorry, we need camera roll permissions to change your profile picture.');
        return;
      }

      // Launch image picker
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        const selectedImage = result.assets[0];
        
        // Show preview and ask for confirmation
        Alert.alert(
          "Change Profile Picture",
          "Do you want to use this image as your profile picture?",
          [
            { text: "Cancel", style: "cancel" },
            { 
              text: "Use This", 
              style: "default",
              onPress: () => uploadProfileImage(selectedImage)
            }
          ]
        );
      }
    } catch (error) {
      console.error("Error picking image:", error);
      Alert.alert("Error", "Failed to pick image. Please try again.");
    }
  };

  // Function to upload profile image
  const uploadProfileImage = async (image) => {
    try {
      setUploading(true);
      const token = await SecureStore.getItemAsync("AUTH_TOKEN");
      if (!token) {
        Alert.alert("Session Expired", "Please login again.");
        router.replace("/");
        return;
      }

      // Create form data
      const formData = new FormData();
      
      // Extract file name and type
      const uri = image.uri;
      const filename = uri.split('/').pop();
      const match = /\.(\w+)$/.exec(filename);
      const type = match ? `image/${match[1]}` : 'image/jpeg';

      // Append file
      formData.append('profileImage', {
        uri: Platform.OS === 'ios' ? uri.replace('file://', '') : uri,
        name: filename,
        type: type,
      });

      console.log("Uploading profile image...");
      const res = await fetch(`${API_BASE}/api/upload-profile-image`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'multipart/form-data',
        },
        body: formData,
      });

      const data = await safeJson(res);
      console.log("Upload response:", data);

      if (res.ok) {
        // Update local state with new image URL
        setProfileImage(data.imageUrl || uri);
        setUser(prev => ({
          ...prev,
          profileImage: data.imageUrl || uri
        }));

        Alert.alert("Success", "Profile picture updated successfully!");
        
        // Reload profile data
        setTimeout(() => loadProfileData(), 500);
      } else {
        throw new Error(data?.message || "Failed to upload image");
      }
    } catch (error) {
      console.error("Upload error:", error);
      Alert.alert("Upload Failed", error.message || "Failed to upload profile picture. Make sure 'profileImage' field exists in your database.");
    } finally {
      setUploading(false);
    }
  };

  // Function to remove profile image
  const removeProfileImage = async () => {
    try {
      Alert.alert(
        "Remove Profile Picture",
        "Are you sure you want to remove your profile picture?",
        [
          { text: "Cancel", style: "cancel" },
          { 
            text: "Remove", 
            style: "destructive",
            onPress: async () => {
              const token = await SecureStore.getItemAsync("AUTH_TOKEN");
              if (!token) return;

              const res = await fetch(`${API_BASE}/api/remove-profile-image`, {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${token}`,
                  'Content-Type': 'application/json',
                },
              });

              const data = await safeJson(res);
              if (res.ok) {
                setProfileImage(null);
                setUser(prev => ({ ...prev, profileImage: "" }));
                Alert.alert("Success", "Profile picture removed.");
              } else {
                throw new Error(data?.message || "Failed to remove image");
              }
            }
          }
        ]
      );
    } catch (error) {
      console.error("Remove error:", error);
      Alert.alert("Error", "Failed to remove profile picture.");
    }
  };

  const startEditing = (field, value) => {
    setEditing(field);
    setEditValue(value || "");
  };

  const cancelEditing = () => {
    setEditing(null);
    setEditValue("");
  };

  const saveField = async () => {
    if (!editing || editValue.trim() === "") {
      Alert.alert("Invalid Input", "Please enter a value to save.");
      return;
    }

    try {
      setSaving(true);
      const token = await SecureStore.getItemAsync("AUTH_TOKEN");
      if (!token) {
        Alert.alert("Session Expired", "Please login again.");
        router.replace("/");
        return;
      }

      console.log(`Saving ${editing}: ${editValue}`);

      // Prepare update data - ONLY use fields that exist in Appwrite
      let updateData = {};
      
      if (editing === "phoneNumber") {
        // Clean phone number - remove all non-digit characters except +
        const cleanedPhone = editValue.replace(/[^\d+]/g, '');
        if (cleanedPhone.length < 10) {
          Alert.alert("Invalid Phone", "Please enter a valid phone number (at least 10 digits)");
          setSaving(false);
          return;
        }
        
        // SEND ONLY Phone_number (exact case as in your database)
        // DO NOT send phoneNumber or phone - Appwrite doesn't recognize them
        updateData.Phone_number = cleanedPhone;
        
      } else if (editing === "displayName") {
        if (editValue.trim().length < 2) {
          Alert.alert("Invalid Name", "Display name must be at least 2 characters");
          setSaving(false);
          return;
        }
        updateData.displayName = editValue.trim();
      }

      console.log("Sending update data (Appwrite-compatible):", updateData);

      const res = await fetch(`${API_BASE}/api/update-profile`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(updateData),
      });

      console.log("Response status:", res.status);
      const data = await safeJson(res);
      console.log("Response data:", data);

      if (res.ok) {
        // Update local state
        setUser(prev => ({
          ...prev,
          [editing]: editing === "phoneNumber" ? updateData.Phone_number : updateData.displayName
        }));

        // Update SecureStore cache
        if (editing === "displayName") {
          await SecureStore.setItemAsync("USER_DISPLAY", editValue.trim());
        }

        Alert.alert("Success", "Profile updated successfully!");
        setEditing(null);
        setEditValue("");
        
        // Reload to verify
        setTimeout(() => loadProfileData(), 1000);
      } else {
        throw new Error(data?.message || `Update failed with status ${res.status}`);
      }

    } catch (error) {
      console.error("Save error:", error);
      Alert.alert(
        "Update Failed", 
        error.message || "Failed to update profile. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  const EditableField = ({ label, field, value, type = "text" }) => {
    if (editing === field) {
      return (
        <View style={styles.fieldRow}>
          <Text style={styles.fieldLabel}>{label}</Text>
          <TextInput
            style={styles.editInput}
            value={editValue}
            onChangeText={setEditValue}
            placeholder={`Enter ${label.toLowerCase()}`}
            placeholderTextColor="#9ca3af"
            keyboardType={type === "phone" ? "phone-pad" : "default"}
            autoFocus
            maxLength={field === "phoneNumber" ? 20 : 50}
            editable={!saving}
          />
          <View style={styles.editButtons}>
            <TouchableOpacity
              style={[styles.actionButton, styles.cancelButton]}
              onPress={cancelEditing}
              disabled={saving}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionButton, styles.saveButton, saving && styles.disabled]}
              onPress={saveField}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.saveButtonText}>Save</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    return (
      <View style={styles.fieldRow}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <View style={styles.fieldValueRow}>
          <Text style={styles.fieldValue}>{value || "—"}</Text>
          {(field === "displayName" || field === "phoneNumber") && (
            <TouchableOpacity
              style={styles.editButton}
              onPress={() => startEditing(field, value)}
              disabled={saving || uploading}
            >
              <Text style={styles.editButtonText}>Edit</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const ReadOnlyField = ({ label, value }) => (
    <View style={styles.fieldRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue}>{value || "—"}</Text>
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#111827" />
          <Text style={styles.loadingText}>Loading profile...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <KeyboardAvoidingView
          style={styles.screen}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={Platform.OS === "ios" ? 10 : 0}
        >
          {/* Topbar */}
          <View style={styles.topbar}>
            <TouchableOpacity onPress={() => router.back()}>
              <Text style={styles.backButton}>← Back</Text>
            </TouchableOpacity>
            <Text style={styles.topbarTitle}>My Profile</Text>
            <View style={{ width: 60 }} /> {/* Spacer */}
          </View>

          <ScrollView
            contentContainerStyle={styles.container}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Profile Header with Image */}
            <View style={styles.headerCard}>
              <View style={styles.avatarContainer}>
                <TouchableOpacity 
                  style={styles.avatarTouchable}
                  onPress={pickProfileImage}
                  disabled={uploading}
                >
                  {profileImage ? (
                    <Image 
                      source={{ uri: profileImage }} 
                      style={styles.profileImage}
                    />
                  ) : (
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>
                        {user.displayName?.charAt(0) || user.username?.charAt(0) || "U"}
                      </Text>
                    </View>
                  )}
                  <View style={styles.cameraIcon}>
                    <Text style={styles.cameraIconText}>📷</Text>
                  </View>
                </TouchableOpacity>
                
                {profileImage && (
                  <TouchableOpacity 
                    style={styles.removeImageButton}
                    onPress={removeProfileImage}
                    disabled={uploading}
                  >
                    <Text style={styles.removeImageText}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>
              
              <Text style={styles.userName}>
                {user.displayName || user.username || "User"}
              </Text>
              <Text style={styles.userEmail}>{user.email}</Text>
              
              {uploading && (
                <View style={styles.uploadingIndicator}>
                  <ActivityIndicator size="small" color="#3b82f6" />
                  <Text style={styles.uploadingText}>Uploading...</Text>
                </View>
              )}
            </View>

            {/* Personal Information Section */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Personal Information</Text>
              
              <EditableField 
                label="Display Name" 
                field="displayName" 
                value={user.displayName}
              />
              
              <ReadOnlyField label="Email" value={user.email} />
              
              <EditableField 
                label="Phone Number" 
                field="phoneNumber" 
                value={user.phoneNumber}
                type="phone"
              />
              
              <ReadOnlyField label="Username" value={user.username} />
              <ReadOnlyField label="User ID" value={user.id ? `${user.id.substring(0, 8)}...` : "—"} />
            </View>

            {/* Database Setup Instructions */}
            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>Database Setup Required</Text>
              <Text style={styles.infoText}>
                For profile pictures to work, add "profileImage" field to your Appwrite users collection:
              </Text>
              <Text style={styles.infoText}>1. Go to Appwrite Console</Text>
              <Text style={styles.infoText}>2. Database → Users Collection</Text>
              <Text style={styles.infoText}>3. Add Attribute: Key="profileImage", Type="string"</Text>
            </View>

            {/* Action Buttons */}
            <View style={styles.actionsCard}>
              <TouchableOpacity 
                style={styles.refreshButton}
                onPress={loadProfileData}
                disabled={loading || saving || uploading}
              >
                <Text style={styles.refreshButtonText}>
                  {loading ? "Refreshing..." : "Refresh Profile"}
                </Text>
              </TouchableOpacity>
              
              <TouchableOpacity 
                style={styles.logoutButton}
                onPress={async () => {
                  await SecureStore.deleteItemAsync("AUTH_TOKEN");
                  await SecureStore.deleteItemAsync("USER_DISPLAY");
                  await SecureStore.deleteItemAsync("USER_EMAIL");
                  router.replace("/");
                }}
                disabled={saving || uploading}
              >
                <Text style={styles.logoutButtonText}>Logout</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.footerSpace} />
          </ScrollView>
        </KeyboardAvoidingView>
      </TouchableWithoutFeedback>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { 
    flex: 1, 
    backgroundColor: "#fff" 
  },

  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },

  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: "#6b7280",
  },

  topbar: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
    backgroundColor: "#ffffff",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },

  backButton: {
    color: "#3b82f6",
    fontWeight: "600",
    fontSize: 14,
  },

  topbarTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#111827",
    letterSpacing: 0.2,
  },

  container: {
    paddingHorizontal: 18,
    paddingVertical: 22,
    maxWidth: 520,
    alignSelf: "center",
    width: "100%",
  },

  headerCard: {
    alignItems: "center",
    padding: 24,
    backgroundColor: "#f8fafc",
    borderRadius: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },

  avatarContainer: {
    position: 'relative',
    marginBottom: 16,
  },

  avatarTouchable: {
    position: 'relative',
  },

  avatar: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: "#111827",
    alignItems: "center",
    justifyContent: "center",
  },

  profileImage: {
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 3,
    borderColor: "#ffffff",
  },

  avatarText: {
    fontSize: 36,
    fontWeight: "900",
    color: "#fff",
  },

  cameraIcon: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: '#3b82f6',
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#ffffff',
  },

  cameraIconText: {
    fontSize: 16,
  },

  removeImageButton: {
    position: 'absolute',
    top: -5,
    right: -5,
    backgroundColor: '#ef4444',
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#ffffff',
  },

  removeImageText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: 'bold',
  },

  uploadingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    backgroundColor: '#eff6ff',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },

  uploadingText: {
    marginLeft: 8,
    fontSize: 12,
    color: '#3b82f6',
    fontWeight: '600',
  },

  infoCard: {
    borderRadius: 12,
    padding: 16,
    backgroundColor: "#f0f9ff",
    borderWidth: 1,
    borderColor: "#7dd3fc",
    marginBottom: 16,
  },

  infoTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0369a1",
    marginBottom: 8,
  },

  infoText: {
    fontSize: 12,
    color: "#0369a1",
    marginBottom: 4,
  },

  userName: {
    fontSize: 22,
    fontWeight: "900",
    color: "#111827",
    marginBottom: 4,
  },

  userEmail: {
    fontSize: 14,
    color: "#6b7280",
  },

  sectionCard: {
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    backgroundColor: "#fff",
    marginBottom: 16,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },

  sectionTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: "#111827",
    marginBottom: 16,
  },

  fieldRow: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },

  fieldLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#374151",
    marginBottom: 6,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },

  fieldValue: {
    fontSize: 16,
    color: "#111827",
    fontWeight: "500",
    flex: 1,
  },

  fieldValueRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },

  editButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: "#f3f4f6",
  },

  editButtonText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#111827",
  },

  editInput: {
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    color: "#111827",
    backgroundColor: "#fff",
    marginBottom: 12,
  },

  editButtons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
  },

  actionButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    minWidth: 80,
    alignItems: "center",
  },

  cancelButton: {
    backgroundColor: "#f3f4f6",
  },

  cancelButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#6b7280",
  },

  saveButton: {
    backgroundColor: "#111827",
  },

  saveButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#fff",
  },

  actionsCard: {
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    backgroundColor: "#fff",
    marginBottom: 16,
  },

  refreshButton: {
    backgroundColor: "#f0f9ff",
    borderWidth: 1,
    borderColor: "#bae6fd",
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: "center",
    marginBottom: 12,
  },

  refreshButtonText: {
    color: "#0369a1",
    fontWeight: "700",
    fontSize: 15,
  },

  logoutButton: {
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: "center",
  },

  logoutButtonText: {
    color: "#dc2626",
    fontWeight: "700",
    fontSize: 15,
  },

  disabled: {
    opacity: 0.6,
  },

  footerSpace: {
    height: 40,
  },
});